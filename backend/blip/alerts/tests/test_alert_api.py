from datetime import timedelta
from uuid import uuid4

from django.test import override_settings
from django.urls import reverse
from django.utils import timezone

from blip.alerts.models import Alert, PushKey, Subscription
from blip.alerts.push import public_key
from blip.alerts.tests.browser import Browser, clock
from blip.users.models import User
from blip.users.tests.test_access_token import AccessTokenTestBase
from blip.utils.tests.base import BlipAPITestBase
from blip.world.models import Event

ENDPOINT = "https://web.push.apple.com/QGkAlongSecretAddress"
MORNING = "2026-12-28T06:20:00+05:30"


class AlertTestBase(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        self.settings_url = reverse("alert-settings")
        self.plan_url = reverse("alert-plan")
        self.subscription_url = reverse("alert_subscription-list")
        User.objects.filter(pk=self.user.pk).update(timezone="Asia/Kolkata")
        self.user.refresh_from_db()

    def item(self, mission, **fields):
        return {
            "mission_id": str(mission.external_id),
            "occurrence_date": "2026-12-28",
            "kind": "starts",
            "at": "2026-12-28T06:25:00+05:30",
            "about": "2026-12-28T06:40",
        } | fields

    def put(self, *alerts):
        response = self.client.put(self.plan_url, list(alerts), format="json")
        self.assertEqual(response.status_code, 200, response.data)
        return response

    def subscribe(self, browser):
        response = self.client.post(
            self.subscription_url, browser.subscription(), format="json"
        )
        self.assertEqual(response.status_code, 200, response.data)
        return Subscription.objects.get(external_id=response.data["id"])

    def planned(self):
        """The missions that will be told, with their time."""
        rows = Alert.objects.filter(sent_at=None).order_by("at", "pk")
        return [(row.mission.title, row.kind, row.about) for row in rows]


class SettingsTest(AlertTestBase):
    def test_the_defaults(self):
        response = self.client.get(self.settings_url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data,
            {
                "minutes_before": 15,
                "quiet_from": "22:00",
                "quiet_to": "07:00",
                "devices": 0,
                "public_key": public_key(PushKey.objects.get().private),
            },
        )

    def test_a_change_is_kept_and_the_rest_stays(self):
        for body in ({"minutes_before": 5}, {"quiet_from": "23:30"}):
            response = self.client.patch(self.settings_url, body, format="json")
            self.assertEqual(response.status_code, 200, response.data)
        saved = self.client.get(self.settings_url).data
        self.assertEqual(response.data, saved)
        self.assertEqual(
            [saved[name] for name in ("minutes_before", "quiet_from", "quiet_to")],
            [5, "23:30", "07:00"],
        )
        self.assertFalse(Event.objects.exists())

    def test_validation(self):
        for body, loc in (
            ({"minutes_before": 10}, "minutes_before"),
            ({"quiet_to": "7 AM"}, "quiet_to"),
            ({"quiet_to": None}, "quiet_to"),
            ({"devices": 3}, "devices"),
        ):
            with self.subTest(body):
                response = self.client.patch(self.settings_url, body, format="json")
                self.assert_error(response, 400, "validation_error", [loc])

    def test_the_key_is_made_once(self):
        keys = {self.client.get(self.settings_url).data["public_key"] for _ in "123"}
        self.assertEqual(len(keys), 1)
        self.assertEqual(PushKey.objects.count(), 1)


class PlanTest(AlertTestBase):
    def setUp(self):
        super().setUp()
        self.ferry = self.create_mission(title="Catch the ferry")
        self.stall = self.create_mission(title="Open the market stall")
        self.ferry_at = ("Catch the ferry", "starts", "2026-12-28T06:40")

    def test_a_plan_replaces_the_one_before(self):
        stall = self.item(
            self.stall, at="2026-12-28T08:45:00+05:30", about="2026-12-28T09:00"
        )
        with clock(MORNING):
            response = self.put(self.item(self.ferry), stall)
            self.assertEqual(response.data["minutes_before"], 15)
            self.assertEqual(len(self.planned()), 2)
            self.put(stall)
            self.assertEqual(
                self.planned(),
                [("Open the market stall", "starts", "2026-12-28T09:00")],
            )
            self.put()
            self.assertEqual(self.planned(), [])
        self.assertFalse(Event.objects.exists())

    def test_a_mission_that_is_gone_or_not_mine_is_left_out(self):
        gone = self.create_mission()
        gone.delete()
        foreign = self.create_mission(owner=self.create_user(username="other"))
        with clock(MORNING):
            self.put(
                self.item(gone),
                self.item(foreign),
                self.item(self.ferry) | {"mission_id": str(uuid4())},
                self.item(self.ferry),
            )
        self.assertEqual(self.planned(), [self.ferry_at])

    def test_a_plan_of_somebody_else_stays(self):
        with clock(MORNING):
            self.put(self.item(self.ferry))
            self.client.force_authenticate(self.create_user(username="other"))
            self.put()
        self.assertEqual(self.planned(), [self.ferry_at])

    def test_what_was_sent_is_not_planned_again_that_day(self):
        with clock(MORNING):
            self.put(self.item(self.ferry))
        Alert.objects.update(sent_at="2026-12-28T06:25:01+05:30")
        with clock("2026-12-28T06:25:30+05:30"):
            self.put(
                self.item(self.ferry),
                self.item(self.stall),
                self.item(self.ferry, kind="opens"),
            )
        self.assertNotIn(self.ferry_at, self.planned())
        self.assertEqual(len(self.planned()), 2)
        # Moved to the afternoon: one alert for each mission and kind on a day.
        with clock("2026-12-28T06:50:00+05:30"):
            later = {"at": "2026-12-28T14:45:00+05:30", "about": "2026-12-28T15:00"}
            Alert.objects.filter(sent_at=None).delete()
            self.put(self.item(self.ferry, **later))
            self.assertEqual(self.planned(), [])
            tomorrow = {"at": "2026-12-29T06:25:00+05:30", "about": "2026-12-29T06:40"}
            self.put(self.item(self.ferry, **tomorrow))
            self.assertEqual(len(self.planned()), 1)

    def test_one_that_is_due_is_not_lost_when_a_new_plan_comes(self):
        """The app opens in the second in which the alert is due."""
        with clock(MORNING):
            self.put(self.item(self.ferry))
        with clock("2026-12-28T06:25:01+05:30"):
            self.put()
            self.assertEqual(self.planned(), [self.ferry_at])
            # A newer version of the same one takes its place.
            self.put(self.item(self.ferry, about="2026-12-28T06:45"))
        self.assertEqual(
            self.planned(), [("Catch the ferry", "starts", "2026-12-28T06:45")]
        )

    def test_sent_ones_are_forgotten_after_two_days(self):
        with clock(MORNING):
            self.put(self.item(self.ferry), self.item(self.stall))
        first, second = Alert.objects.order_by("pk")
        now = timezone.now()
        Alert.objects.filter(pk=first.pk).update(sent_at=now - timedelta(hours=49))
        Alert.objects.filter(pk=second.pk).update(sent_at=now - timedelta(hours=47))
        self.put()
        self.assertEqual(Alert.objects.get(), second)

    def test_validation(self):
        good = self.item(self.ferry)
        many = [
            self.item(self.ferry, about=f"{timezone.now():%Y}-01-{day:02}T{hour:02}:00")
            for day in range(1, 32)
            for hour in (6,)
        ]
        many += [item | {"kind": "opens"} for item in many]
        for body, loc in (
            ({"alerts": [good]}, None),
            ([good | {"title": "Catch the ferry"}], [0, "title"]),
            ([good | {"kind": "test"}], [0, "kind"]),
            ([good | {"at": "2026-12-28T06:25"}], [0, "at"]),
            ([good | {"about": "06:40"}], [0, "about"]),
            ([good | {"about": "2026-06-31T06:40"}], [0, "about"]),
            ([good, good], None),
            ([good, good | {"about": "2026-12-28T15:00"}], None),
            (many[:61], None),
        ):
            with self.subTest(body):
                response = self.client.put(self.plan_url, body, format="json")
                self.assert_error(response, 400, "validation_error", loc)
        self.assertFalse(Alert.objects.exists())
        self.put(*many[:60])


class SubscriptionTest(AlertTestBase):
    def setUp(self):
        super().setUp()
        self.browser = Browser(ENDPOINT)

    def detail_url(self, subscription, name="detail"):
        return reverse(
            f"alert_subscription-{name}", kwargs={"id": subscription.external_id}
        )

    def test_the_answer_never_has_the_address(self):
        response = self.client.post(
            self.subscription_url, self.browser.subscription(), format="json"
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(set(response.data), {"id", "created_date"})
        self.assertEqual(self.client.get(self.settings_url).data["devices"], 1)
        self.assertNotIn("QGk", str(Subscription.objects.get()))

    def test_the_same_browser_again_is_the_same_row_with_its_new_keys(self):
        first = self.subscribe(self.browser)
        renewed = Browser(ENDPOINT)
        self.assertEqual(self.subscribe(renewed), first)
        first.refresh_from_db()
        self.assertEqual(first.auth, renewed.subscription()["keys"]["auth"])

    def test_only_an_address_and_keys_of_a_browser_are_taken(self):
        good = self.browser.subscription()
        keys = good["keys"]
        for body, loc in (
            (good | {"endpoint": "https://example.net/"}, ["endpoint"]),
            (good | {"endpoint": "http://127.0.0.1:8000/"}, ["endpoint"]),
            (good | {"endpoint": ENDPOINT + "x" * 1000}, ["endpoint"]),
            (good | {"keys": keys | {"p256dh": "AAAA"}}, ["keys", "p256dh"]),
            # As long as a key, and no point of the curve.
            (good | {"keys": keys | {"p256dh": "B" * 87}}, ["keys", "p256dh"]),
            (good | {"keys": keys | {"auth": "AAAA"}}, ["keys", "auth"]),
            (good | {"keys": keys | {"auth": "ä" * 22}}, ["keys", "auth"]),
            ({"endpoint": ENDPOINT}, ["keys"]),
        ):
            with self.subTest(body):
                response = self.client.post(self.subscription_url, body, format="json")
                self.assert_error(response, 400, "validation_error", loc)
        self.assertFalse(Subscription.objects.exists())

    def test_it_can_be_ended_only_by_its_owner(self):
        subscription = self.subscribe(self.browser)
        self.client.force_authenticate(self.create_user(username="other"))
        for method, name in (("delete", "detail"), ("post", "test")):
            url = self.detail_url(subscription, name)
            response = getattr(self.client, method)(url, {}, format="json")
            self.assert_error(response, 404, "object_not_found")
        self.client.force_authenticate(self.user)
        response = self.client.delete(self.detail_url(subscription))
        self.assertEqual(response.status_code, 204)
        self.assertFalse(Subscription.objects.exists())

    def test_signing_out_ends_the_alerts_until_the_browser_comes_back(self):
        subscription = self.subscribe(self.browser)
        self.client.post(reverse("auth-logout"))
        self.user.refresh_from_db()
        self.assertEqual(self.client.get(self.settings_url).data["devices"], 0)
        self.assertEqual(self.subscribe(self.browser), subscription)
        self.assertEqual(self.client.get(self.settings_url).data["devices"], 1)

    def test_a_test_waits_for_the_program_and_survives_a_new_plan(self):
        subscription = self.subscribe(self.browser)
        ferry = self.create_mission()
        url = self.detail_url(subscription, "test")
        foreign = self.create_mission(owner=self.create_user(username="other"))
        for body, mission in (
            ({"mission_id": str(ferry.external_id)}, ferry),
            ({"mission_id": str(foreign.external_id)}, None),
            ({}, None),
        ):
            response = self.client.post(url, body, format="json")
            self.assertEqual(response.status_code, 204, response.data)
            self.put()
            alert = Alert.objects.get()
            self.assertEqual((alert.kind, alert.mission), ("test", mission))
            self.assertEqual(alert.subscription, subscription)


@override_settings(BLIP_LOGIN_RATE="100/min")
class AgentTest(AccessTokenTestBase):
    """What an agent with a key can do here: replace the plan, and nothing else."""

    def test_a_key_that_may_write_replaces_the_plan(self):
        ferry = self.create_mission()
        body = [
            {
                "mission_id": str(ferry.external_id),
                "occurrence_date": "2026-12-28",
                "kind": "starts",
                "at": "2026-12-28T06:25:00+05:30",
                "about": "2026-12-28T06:40",
            }
        ]
        url = reverse("alert-plan")
        writer, reader = self.make()["token"], self.make(read_only=True)["token"]
        response = self.ask(reader, "put", url, body)
        self.assert_error(response, 403, "permission_denied")
        self.assertFalse(Alert.objects.exists())
        response = self.ask(writer, "put", url, body)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["minutes_before"], 15)
        self.assertEqual(Alert.objects.get().mission, ferry)

    def test_a_key_opens_nothing_else(self):
        subscription = Subscription.objects.create(
            owner=self.user, endpoint=ENDPOINT, token_version=0
        )
        args = [subscription.external_id]
        key = self.make()["token"]
        for method, url, body in (
            ("get", reverse("alert-settings"), None),
            ("patch", reverse("alert-settings"), {"minutes_before": 5}),
            ("get", reverse("alert-plan"), None),
            (
                "post",
                reverse("alert_subscription-list"),
                Browser(ENDPOINT).subscription(),
            ),
            ("delete", reverse("alert_subscription-detail", args=args), None),
            ("post", reverse("alert_subscription-test", args=args), {}),
        ):
            with self.subTest(url):
                response = self.ask(key, method, url, body)
                self.assertEqual(response.status_code, 403, response.content)
        self.assertEqual(Subscription.objects.get(), subscription)
