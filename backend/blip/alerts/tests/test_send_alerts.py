"""The program beside the API, against a push service and browsers of our own."""

import json
from threading import Event as Signal
from threading import Thread
from unittest.mock import patch
from uuid import uuid4

import jwt
from django.conf import settings
from django.core.management import call_command
from django.db import OperationalError, connection, transaction
from django.test import TransactionTestCase
from django.urls import reverse

from blip.alerts import push, sender
from blip.alerts.management.commands import send_alerts
from blip.alerts.models import Alert, PushKey, Subscription
from blip.alerts.sender import Sender
from blip.alerts.tests.browser import Browser, PushService, clock
from blip.alerts.tests.test_alert_api import MORNING, AlertTestBase
from blip.alerts.views import replace_plan
from blip.users.models import User
from blip.world.models import Chapter, Mission

CASES = json.loads((settings.CONTRACTS_DIR / "alert-message.json").read_text())["cases"]
DUE = "2026-12-28T06:25:00+05:30"


class SendAlertsTest(AlertTestBase):
    def setUp(self):
        super().setUp()
        self.service = PushService(self)
        self.phone = Browser(f"{self.service.origin}/phone")
        with clock(MORNING):
            self.place = self.create_place()
            self.ferry = self.create_mission(
                title="Catch the ferry", place=self.place, starts_on="2026-12-28"
            )
            self.subscription = self.subscribe(self.phone)

    def run_at(self, time, program=None):
        """One round. Nothing private may stand in what it logs."""
        with clock(time), self.assertLogs("blip", "INFO") as logged:
            sender.logger.info("start")  # assertLogs fails when there is none
            (program or Sender()).step()
        text = "\n".join(logged.output)
        for secret in ("ferry", "stall", "06:", "6:4", "127.0.0.1", "phone", "laptop"):
            self.assertNotIn(secret, text.lower())
        return text

    def got(self, browser=None):
        return self.service.messages(browser or self.phone)

    # What arrives

    def test_each_message_arrives_and_says_what_the_contract_says(self):
        missions = {self.ferry.title: self.ferry}
        packed = {"id": str(uuid4()), "text": "Tea", "ticked_for": "2026-12-27"}
        for case in CASES:
            message = case["message"]
            with self.subTest(message["kind"]), clock(DUE):
                mission = missions.get(message["title"]) or self.create_mission(
                    title=message["title"]
                )
                Mission.objects.filter(pk=mission.pk).update(
                    external_id=message["mission_id"],
                    checklist=[
                        packed,
                        *(
                            {"id": str(uuid4()), "text": text, "ticked_for": None}
                            for text in message.get("not_ticked", [])
                        ),
                    ],
                    chapter=self.create_chapter(message.get("not_ticked_count", 0) - 3),
                )
                if message["kind"] == "test":
                    url = reverse(
                        "alert_subscription-test", args=[self.subscription.external_id]
                    )
                    body = {"mission_id": message["mission_id"]}
                    self.client.post(url, body, format="json")
                else:
                    names = ("mission_id", "occurrence_date", "kind", "about")
                    fields = {name: message[name] for name in names}
                    self.put({"at": DUE, **fields})
                self.run_at(DUE)
                self.assertEqual(self.got()[-1], message)
        self.assertEqual(len(self.got()), len(CASES))

    def create_chapter(self, items):
        """With one thing that is packed, and so many that are not."""
        ticks = ["2026-12-27", *[None] * max(items, 0)]
        return Chapter.objects.create(
            owner=self.user,
            title="Lantern festival",
            starts_on="2026-12-28",
            checklist=[
                {"id": str(uuid4()), "text": f"Thing {tick}", "ticked_for": tick}
                for tick in ticks
            ],
        )

    def test_a_tick_of_yesterday_says_nothing_about_today(self):
        """On a mission that repeats, every turn has its own ticks."""
        checklist = [
            {"id": str(uuid4()), "text": text, "ticked_for": day}
            for text, day in (("Ticket", "2026-12-27"), ("Coat", "2026-12-28"))
        ]
        with clock(MORNING):
            Mission.objects.filter(pk=self.ferry.pk).update(
                checklist=checklist, recurrence={"type": "daily", "every": 1}
            )
            self.put(self.item(self.ferry))
        self.run_at(DUE)
        self.assertEqual(self.got()[-1]["not_ticked"], ["Ticket"])

    def test_the_push_service_can_tell_who_sends_and_for_how_long(self):
        with clock(MORNING):
            self.put(self.item(self.ferry))
        self.run_at("2026-12-28T06:26:00+05:30")
        ((_, headers, body),) = self.service.received
        self.assertNotIn(b"ferry", body)
        self.assertEqual(headers["Content-Encoding"], "aes128gcm")
        self.assertEqual(headers["Urgency"], "high")
        # Ten minutes after it was due, a phone that was off gets nothing.
        self.assertEqual(headers["TTL"], str(9 * 60))
        scheme, token, key = headers["Authorization"].split(" ")
        self.assertEqual(scheme, "vapid")
        shown = self.client.get(self.settings_url).data["public_key"]
        self.assertEqual(key, f"k={shown}")
        claims = jwt.decode(
            token.removeprefix("t=").removesuffix(","),
            push.read_point(shown),
            algorithms=["ES256"],
            audience=self.service.origin,
        )
        self.assertEqual(claims["sub"], settings.BLIP_PUSH_CONTACT)

    def test_every_device_gets_it_and_a_test_only_one(self):
        laptop = Browser(f"{self.service.origin}/laptop")
        subscription = self.subscribe(laptop)
        with clock(MORNING):
            self.put(self.item(self.ferry))
        self.run_at(DUE)
        self.assertEqual((len(self.got()), len(self.got(laptop))), (1, 1))
        url = reverse("alert_subscription-test", args=[subscription.external_id])
        with clock(DUE):
            self.client.post(url, {}, format="json")
        self.run_at(DUE)
        self.assertEqual((len(self.got()), len(self.got(laptop))), (1, 2))
        self.assertEqual(self.got(laptop)[-1]["title"], "")

    # When

    def test_it_goes_out_in_its_minute_and_never_ten_minutes_late(self):
        later = self.item(self.ferry, about="2026-12-28T06:55")
        for time, count in (
            ("2026-12-28T06:24:59+05:30", 0),
            ("2026-12-28T06:25:00+05:30", 1),
            ("2026-12-28T06:34:59+05:30", 1),
            ("2026-12-28T06:35:00+05:30", 0),
        ):
            with self.subTest(time):
                Alert.objects.all().delete()
                self.service.received.clear()
                with clock(MORNING):
                    self.put(later)
                self.run_at(time)
                self.assertEqual(len(self.got()), count)
                # One that is too late is gone, and does not come tomorrow.
                waits = Alert.objects.filter(sent_at=None).exists()
                self.assertEqual(waits, time < DUE)

    def test_it_is_not_sent_when_it_is_no_longer_true(self):
        """With 5 minutes before, one that is 6 minutes late says "starts" of the past."""
        for kind, count in (("starts", 0), ("opens", 0), ("overdue", 1)):
            with self.subTest(kind):
                self.service.received.clear()
                with clock(MORNING):
                    self.put(self.item(self.ferry, kind=kind, about="2026-12-28T06:30"))
                self.run_at("2026-12-28T06:31:00+05:30")
                self.assertEqual(len(self.got()), count)

    def test_the_time_it_tells_about_is_on_the_users_clock(self):
        User.objects.update(timezone="America/New_York")
        with clock(MORNING):
            self.put(self.item(self.ferry, about="2026-12-27T19:56"))
        self.run_at("2026-12-28T06:25:59+05:30")
        self.assertEqual(len(self.got()), 1)

    # Once

    def test_it_is_never_sent_twice(self):
        with clock(MORNING):
            self.put(self.item(self.ferry))
        program = Sender()
        for time in (DUE, "2026-12-28T06:25:02+05:30", "2026-12-28T06:26:00+05:30"):
            self.run_at(time, program)
            self.run_at(time)  # and by one that has just started
            with clock(time):
                self.put(self.item(self.ferry))
        self.assertEqual(len(self.got()), 1)

    def test_a_program_that_is_killed_while_it_sends_loses_it_and_repeats_nothing(self):
        with clock(MORNING):
            self.put(self.item(self.ferry))
        with (
            patch("blip.alerts.push.requests.post", side_effect=KeyboardInterrupt),
            self.assertRaises(KeyboardInterrupt),
        ):
            self.run_at(DUE)
        self.run_at("2026-12-28T06:25:02+05:30")
        self.assertEqual(self.got(), [])

    # What happened since

    def test_a_mission_that_was_changed_since_is_dropped(self):
        detail = reverse("mission-detail", args=[self.ferry.external_id])
        record = reverse("mission-record", args=[self.ferry.external_id])
        place = reverse("place-detail", args=[self.place.external_id])

        def happened(verb):
            body = {"verb": verb, "occurrence_date": "2026-12-28"}
            return lambda: self.command("post", record, body)

        for name, change, count in (
            ("nothing", lambda: None, 1),
            ("arrived", happened("arrived"), 1),
            ("started", happened("started"), 0),
            ("completed", happened("completed"), 0),
            ("skipped", happened("skipped"), 0),
            ("changed", lambda: self.command("patch", detail, {"title": "Boat"}), 0),
            ("its place is gone", lambda: self.command("delete", place), 0),
            ("deleted", lambda: self.command("delete", detail), 0),
        ):
            with self.subTest(name):
                Alert.objects.all().delete()
                self.service.received.clear()
                with clock(MORNING):
                    self.put(self.item(self.ferry))
                with clock("2026-12-28T06:24:00+05:30"):
                    response = change()
                    self.assertIn(getattr(response, "status_code", 200), (200, 204))
                self.run_at(DUE)
                self.assertEqual(len(self.got()), count)
                self.assertEqual(Alert.objects.count(), count)

    def test_a_change_before_the_plan_does_not_matter(self):
        detail = reverse("mission-detail", args=[self.ferry.external_id])
        with clock(MORNING):
            self.command("patch", detail, {"title": "Catch the boat"})
        with clock("2026-12-28T06:20:01+05:30"):
            self.put(self.item(self.ferry))
        self.run_at(DUE)
        self.assertEqual(
            [message["title"] for message in self.got()], ["Catch the boat"]
        )

    def test_a_device_that_was_signed_out_gets_nothing(self):
        with clock(MORNING):
            self.put(self.item(self.ferry))
        self.client.post(reverse("auth-logout"))
        self.run_at(DUE)
        self.assertEqual(self.service.received, [])

    # Trouble

    def test_a_browser_that_ended_its_subscription_is_removed(self):
        laptop = Browser(f"{self.service.origin}/laptop")
        for status in (404, 410):
            with self.subTest(status):
                Alert.objects.all().delete()
                self.service.received.clear()
                self.subscribe(laptop)
                self.service.status["/laptop"] = status
                with clock(MORNING):
                    self.put(self.item(self.ferry))
                self.run_at(DUE)
                self.assertEqual(len(self.got()), 1)
                self.assertEqual(Subscription.objects.get(), self.subscription)

    def test_a_service_in_trouble_is_asked_again_for_that_device_only(self):
        laptop = Browser(f"{self.service.origin}/laptop")
        self.subscribe(laptop)
        self.service.status["/phone"] = 503
        with clock(MORNING):
            self.put(self.item(self.ferry))
        program = Sender()
        self.run_at(DUE, program)
        self.run_at("2026-12-28T06:25:10+05:30", program)
        self.assertEqual((len(self.got()), len(self.got(laptop))), (1, 1))
        self.run_at("2026-12-28T06:25:20+05:30", program)
        self.assertEqual((len(self.got()), len(self.got(laptop))), (2, 1))
        self.service.status.clear()
        self.run_at("2026-12-28T06:25:40+05:30", program)
        self.run_at("2026-12-28T06:26:00+05:30", program)
        self.assertEqual((len(self.got()), len(self.got(laptop))), (3, 1))
        self.assertEqual(program.again, [])

    def test_it_gives_up_when_it_is_too_late_or_not_wanted_any_more(self):
        for time, change in (
            ("2026-12-28T06:35:00+05:30", lambda: None),
            ("2026-12-28T06:26:00+05:30", lambda: self.ferry.save()),
            ("2026-12-28T06:26:00+05:30", Subscription.objects.all().delete),
        ):
            with self.subTest(time):
                Alert.objects.all().delete()
                with clock(MORNING):
                    self.put(self.item(self.ferry, about="2026-12-28T06:55"))
                program = Sender()
                self.service.status["/phone"] = 503
                self.run_at(DUE, program)
                self.service.status.clear()
                self.service.received.clear()
                with clock("2026-12-28T06:25:30+05:30"):
                    change()
                self.run_at(time, program)
                self.assertEqual(self.service.received, [])
                self.assertEqual(program.again, [])

    def test_no_answer_can_mean_that_it_arrived_so_it_is_not_repeated(self):
        self.service.status["/phone"] = None
        with clock(MORNING):
            self.put(self.item(self.ferry))
        program = Sender()
        self.assertIn("1 unknown", self.run_at(DUE, program))
        self.assertEqual(len(self.got()), 1)
        self.assertEqual(program.again, [])

    def test_no_connection_means_that_it_did_not_arrive(self):
        with clock(MORNING):
            self.put(self.item(self.ferry))
        # Nobody listens on this port.
        self.subscription.endpoint = "http://127.0.0.1:9/phone"
        self.subscription.save()
        program = Sender()
        self.assertIn("1 not yet", self.run_at(DUE, program))
        self.assertEqual(len(program.again), 1)

    def test_a_push_service_cant_send_it_elsewhere(self):
        self.service.status["/phone"] = 307
        with clock(MORNING):
            self.put(self.item(self.ferry))
        self.assertIn("1 refused", self.run_at(DUE))
        self.assertEqual([path for path, *_ in self.service.received], ["/phone"])


class ProgramTest(AlertTestBase):
    def test_it_makes_its_key_at_the_first_start_and_keeps_it(self):
        with self.assertNoLogs("blip", "WARNING"):
            call_command("send_alerts", once=True)
            key = PushKey.objects.get().private
            call_command("send_alerts", once=True)
        self.assertEqual(PushKey.objects.get().private, key)

    def test_it_goes_on_after_the_database_was_away(self):
        """And stops when it is told to, but not in the middle of a round."""
        command = send_alerts.Command()
        rounds = []

        def fail():
            raise OperationalError("the title of a mission")

        def stop():
            command.stop()
            rounds.append("finished")

        plan = iter((fail, lambda: None, stop))

        def step(_):
            rounds.append("round")
            next(plan)()

        with (
            patch.object(Sender, "step", step),
            patch.object(send_alerts.time, "sleep"),
            patch.object(send_alerts.signal, "signal") as asked,
            patch.object(send_alerts.connection, "close") as close,
            self.assertLogs("blip", "INFO") as logged,
            self.assertRaises(SystemExit),
        ):
            command.handle(once=False)
        self.assertEqual(rounds, ["round", "round", "round", "finished"])
        self.assertEqual(asked.call_args.args[1], command.stop)
        close.assert_called_once()
        self.assertNotIn("title", "\n".join(logged.output))

    def test_it_stops_at_once_while_it_rests(self):
        command = send_alerts.Command()
        with (
            patch.object(send_alerts.time, "sleep", lambda _: command.stop()),
            self.assertRaises(SystemExit),
        ):
            command.rest()


class TwoAtOnceTest(TransactionTestCase):
    """With real transactions, as two connections see them."""

    def setUp(self):
        self.user = User.objects.create(username="owner")
        # Both on that morning: a mission that is newer than its plan makes it stale.
        with clock(MORNING):
            self.mission = Mission.objects.create(
                owner=self.user,
                title="Catch the ferry",
                kind="main",
                starts_on="2026-12-28",
            )
            Alert.objects.create(
                owner=self.user,
                mission=self.mission,
                kind="starts",
                at=DUE,
                about="2026-12-28T06:40",
            )

    def in_a_thread(self, work):
        done = []

        def run():
            done.append(work())
            connection.close()

        thread = Thread(target=run)
        thread.start()
        return thread, done

    def test_two_programs_never_take_the_same_alert(self):
        with clock(DUE):
            with transaction.atomic():
                self.assertEqual(len(sender.take_due()), 1)
                thread, others = self.in_a_thread(sender.take_due)
                thread.join(timeout=5)
                self.assertEqual(others, [[]])  # it did not wait for this one
            self.assertEqual(sender.take_due(), [])

    def test_a_plan_that_comes_while_an_alert_leaves_does_not_repeat_it(self):
        ready = Signal()

        def new_plan():
            alert = Alert(
                owner=self.user,
                mission=self.mission,
                kind="starts",
                at=DUE,
                about="2026-12-28T06:40",
            )
            with transaction.atomic():
                User.objects.select_for_update(no_key=True).get(pk=self.user.pk)
                ready.set()
                replace_plan(self.user, [alert])

        with clock(DUE):
            with transaction.atomic():
                self.assertEqual(len(sender.take_due()), 1)
                thread, _ = self.in_a_thread(new_plan)
                ready.wait()
                thread.join(timeout=0.3)
                self.assertTrue(thread.is_alive())  # it waits for this transaction
            thread.join()
            self.assertEqual(sender.take_due(), [])
        self.assertEqual(Alert.objects.count(), 1)
