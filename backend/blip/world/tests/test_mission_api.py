from datetime import date
from uuid import uuid4

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import reverse

from blip.utils.tests.base import BlipAPITestBase
from blip.world.models import Event, Mission

DAILY = {"type": "daily", "every": 1}


def day(date_, start="06:40", end="07:10", cancelled=False):
    return {
        "date": date_,
        "window_start": start,
        "window_end": end,
        "cancelled": cancelled,
    }


class MissionAPITestBase(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        self.list_url = reverse("mission-list")
        self.payload = {
            "title": "Catch the ferry",
            "kind": "main",
            "starts_on": "2026-12-26",
        }

    def detail_url(self, mission):
        return reverse("mission-detail", kwargs={"id": mission.external_id})

    def action_url(self, mission, name):
        return reverse(
            f"mission-{name.replace('_', '-')}", kwargs={"id": mission.external_id}
        )


class MissionCreateTest(MissionAPITestBase):
    def test_create_fills_in_the_defaults(self):
        response = self.command("post", self.list_url, self.payload)
        self.assertEqual(response.status_code, 200, response.data)
        mission = Mission.objects.get()
        self.assertEqual(
            response.data,
            {
                **self.payload,
                "id": str(mission.external_id),
                "place": None,
                "ends_on": None,
                "due_on": None,
                "window_start": None,
                "window_end": None,
                "recurrence": {"type": "once"},
                "overrides": [],
                "after": [],
                "estimate_minutes": None,
                "notes": "",
                "chapter": None,
                "optional": False,
                "checklist": [],
                "created_date": response.data["created_date"],
                "modified_date": response.data["modified_date"],
            },
        )
        self.assertEqual(mission.owner, self.user)
        self.assertEqual(mission.created_by, self.user)
        self.assertEqual(mission.updated_by, self.user)

    def test_create_keeps_every_field_and_the_clients_id(self):
        place = self.create_place()
        other = self.create_mission(title="Buy stamps")
        mission_id = uuid4()
        payload = {
            "id": str(mission_id),
            "title": "  Catch the ferry ",
            "kind": "chore",
            "place": str(place.external_id),
            "starts_on": "2026-12-26",
            "ends_on": "2027-01-10",
            "window_start": "06:40",
            "window_end": "07:10",
            "recurrence": {"type": "weekly", "every": 2, "days": [6, 1]},
            "after": [str(other.external_id)],
            "estimate_minutes": 30,
            "notes": "Take the blue bag",
        }
        response = self.command("post", self.list_url, payload)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["id"], str(mission_id))
        self.assertEqual(response.data["title"], "Catch the ferry")
        self.assertEqual(response.data["place"], str(place.external_id))
        self.assertEqual(response.data["after"], [str(other.external_id)])
        self.assertEqual(
            response.data["recurrence"],
            {"type": "weekly", "every": 2, "days": [1, 6]},
        )
        for key in ("ends_on", "window_start", "window_end", "estimate_minutes"):
            self.assertEqual(response.data[key], payload[key], key)
        mission = Mission.objects.get(external_id=mission_id)
        read = self.client.get(self.detail_url(mission)).data
        self.assertEqual(read, response.data)

    def test_create_validation(self):
        other_user_place = self.create_user(username="someone")
        foreign = self.create_place(owner=other_user_place)
        cases = [
            ({"title": " "}, ["title"]),
            ({"title": "x" * 121}, ["title"]),
            ({"kind": "secret"}, ["kind"]),
            ({"place": str(uuid4())}, ["place"]),
            ({"place": str(foreign.external_id)}, ["place"]),
            (
                {"recurrence": {"type": "daily", "every": 0}},
                ["recurrence", "daily", "every"],
            ),
            (
                {"recurrence": {"type": "daily", "every": 53}},
                ["recurrence", "daily", "every"],
            ),
            ({"recurrence": {"type": "shuffle"}}, ["recurrence"]),
            (
                {"recurrence": {"type": "weekly", "days": []}},
                ["recurrence", "weekly", "days"],
            ),
            (
                {"recurrence": {"type": "monthly", "day_of_month": 32}},
                ["recurrence", "monthly", "day_of_month"],
            ),
            ({"estimate_minutes": 0}, ["estimate_minutes"]),
            ({"estimate_minutes": 1441}, ["estimate_minutes"]),
            ({"after": [str(uuid4()) for _ in range(11)]}, ["after"]),
            ({"starts_on": "2026-02-30"}, ["starts_on"]),
            ({"window_start": "25:00"}, ["window_start"]),
            ({"notes": None}, ["notes"]),
            ({"window_end": "7pm"}, ["window_end"]),
            ({"created_date": "2026-12-26T00:00:00Z"}, ["created_date"]),
            ({"overrides": []}, ["overrides"]),
            ({"ends_on": "2027-01-01"}, ["ends_on"]),
        ]
        for change, loc in cases:
            with self.subTest(change):
                response = self.command(
                    "post", self.list_url, {**self.payload, **change}
                )
                self.assert_error(response, 400, "validation_error", loc)
        for name in self.payload:
            with self.subTest(missing=name):
                payload = {k: v for k, v in self.payload.items() if k != name}
                response = self.command("post", self.list_url, payload)
                self.assert_error(response, 400, "validation_error", [name])
        self.assertFalse(Mission.objects.exists())
        self.assertFalse(Event.objects.exists())

    def test_create_dates_that_do_not_fit_together(self):
        cases = [
            ({"due_on": "2027-01-01", "recurrence": DAILY}, ["due_on"]),
            ({"ends_on": "2026-12-01", "recurrence": DAILY}, ["ends_on"]),
            ({"due_on": "2026-12-01"}, ["due_on"]),
            ({"ends_on": "2027-01-01"}, ["ends_on"]),
        ]
        for change, loc in cases:
            with self.subTest(change):
                response = self.command(
                    "post", self.list_url, {**self.payload, **change}
                )
                self.assert_error(response, 400, "validation_error", loc)
        self.assertFalse(Mission.objects.exists())

    def test_create_keeps_a_due_date_for_a_once_mission(self):
        response = self.command(
            "post", self.list_url, {**self.payload, "due_on": "2027-01-01"}
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["due_on"], "2027-01-01")
        self.assertEqual(response.data["recurrence"], {"type": "once"})
        self.assertEqual(Mission.objects.get().due_on, date(2027, 1, 1))

    def test_create_with_its_own_id_in_after_is_a_cycle(self):
        mission_id = uuid4()
        response = self.command(
            "post",
            self.list_url,
            {**self.payload, "id": str(mission_id), "after": [str(mission_id)]},
        )
        self.assert_error(response, 409, "cycle", ["after"])
        self.assertFalse(Mission.all_objects.exists())

    def test_create_refuses_an_id_that_was_ever_used(self):
        mission = self.create_mission()
        mission.delete()
        payload = {**self.payload, "id": str(mission.external_id)}
        response = self.command("post", self.list_url, payload)
        self.assert_error(response, 400, "validation_error", ["id"])

    def test_create_with_after_links_the_missions(self):
        first = self.create_mission(title="Wash up")
        response = self.command(
            "post", self.list_url, {**self.payload, "after": [str(first.external_id)]}
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["after"], [str(first.external_id)])


class MissionReadTest(MissionAPITestBase):
    def test_list_is_newest_first_and_in_pages(self):
        missions = [self.create_mission(title=f"Mission {i}") for i in range(3)]
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["count"], 3)
        self.assertEqual(
            [item["id"] for item in response.data["results"]],
            [str(mission.external_id) for mission in reversed(missions)],
        )
        page = self.client.get(self.list_url, {"limit": 1, "offset": 1}).data
        self.assertEqual(page["count"], 3)
        self.assertEqual([item["title"] for item in page["results"]], ["Mission 1"])

    def count_queries(self, url):
        with CaptureQueriesContext(connection) as queries:
            response = self.client.get(url)
        self.assertEqual(response.status_code, 200, response.data)
        return len(queries)

    def test_list_does_not_query_per_mission(self):
        self.create_mission(place=self.create_place(), after=[])
        one = self.count_queries(self.list_url)
        for _ in range(4):
            self.create_mission(place=self.create_place(), after=[])
        self.assertEqual(self.count_queries(self.list_url), one)

    def test_list_shows_the_links_of_each_mission(self):
        first = self.create_mission()
        second = self.create_mission(after=[first])
        results = self.client.get(self.list_url).data["results"]
        by_id = {item["id"]: item for item in results}
        self.assertEqual(
            by_id[str(second.external_id)]["after"], [str(first.external_id)]
        )
        self.assertEqual(by_id[str(first.external_id)]["after"], [])

    def test_retrieve_unknown(self):
        url = reverse("mission-detail", kwargs={"id": uuid4()})
        self.assert_error(self.client.get(url), 404, "object_not_found")


class MissionUpdateTest(MissionAPITestBase):
    def test_update_changes_only_what_was_sent(self):
        mission = self.create_mission(notes="Hi", estimate_minutes=20)
        before = self.client.get(self.detail_url(mission)).data
        response = self.command("patch", self.detail_url(mission), {"title": "New"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data,
            {
                **before,
                "title": "New",
                "modified_date": response.data["modified_date"],
            },
        )
        self.assertGreater(response.data["modified_date"], before["modified_date"])
        self.assertEqual(self.client.get(self.detail_url(mission)).data, response.data)

    def test_null_clears_place_and_the_others_stay(self):
        place = self.create_place()
        mission = self.create_mission(place=place, notes="Keep me")
        response = self.command("patch", self.detail_url(mission), {"place": None})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertIsNone(response.data["place"])
        self.assertEqual(response.data["notes"], "Keep me")
        mission.refresh_from_db()
        self.assertIsNone(mission.place)

    def test_update_refuses_a_place_that_is_not_yours(self):
        other = self.create_user(username="someone")
        foreign = self.create_place(owner=other)
        mission = self.create_mission()
        response = self.command(
            "patch", self.detail_url(mission), {"place": str(foreign.external_id)}
        )
        self.assert_error(response, 400, "validation_error", ["place"])

    def test_update_validation(self):
        mission = self.create_mission()
        cases = [
            ({"title": None}, ["title"]),
            ({"notes": None}, ["notes"]),
            ({"kind": None}, ["kind"]),
            ({"nme": "Typo"}, ["nme"]),
            ({"id": str(uuid4())}, ["id"]),
        ]
        for change, loc in cases:
            with self.subTest(change):
                response = self.command("patch", self.detail_url(mission), change)
                self.assert_error(response, 400, "validation_error", loc)

    def test_update_dates_that_do_not_fit_with_the_stored_ones(self):
        ends = self.create_mission(
            starts_on=date(2026, 12, 26), recurrence=DAILY, ends_on=date(2027, 1, 5)
        )
        once = self.create_mission(
            starts_on=date(2026, 12, 26), due_on=date(2027, 1, 5)
        )
        cases = [
            (ends, {"starts_on": "2027-01-10"}, ["ends_on"]),
            (ends, {"recurrence": {"type": "once"}}, ["ends_on"]),
            (once, {"recurrence": DAILY}, ["due_on"]),
            (once, {"due_on": "2026-01-01"}, ["due_on"]),
        ]
        for mission, change, loc in cases:
            with self.subTest(change):
                response = self.command("patch", self.detail_url(mission), change)
                self.assert_error(response, 400, "validation_error", loc)

    def test_put_is_not_offered(self):
        response = self.command("put", self.detail_url(self.create_mission()), {})
        self.assert_error(response, 405, "validation_error")

    # `after`

    def test_after_sets_the_links(self):
        first, second = self.create_mission(), self.create_mission()
        response = self.command(
            "patch",
            self.detail_url(second),
            {"after": [str(first.external_id)]},
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["after"], [str(first.external_id)])
        read = self.client.get(self.detail_url(second)).data
        self.assertEqual(read["after"], [str(first.external_id)])

    def test_after_refuses_what_is_not_a_mission_of_the_user(self):
        other = self.create_user(username="someone")
        foreign = self.create_mission(owner=other)
        gone = self.create_mission()
        gone.delete()
        mission = self.create_mission()
        for ids in (
            [str(uuid4())],
            [str(foreign.external_id)],
            [str(gone.external_id)],
        ):
            with self.subTest(ids=ids):
                response = self.command(
                    "patch", self.detail_url(mission), {"after": ids}
                )
                self.assert_error(response, 400, "validation_error", ["after"])
        mission.refresh_from_db()
        self.assertFalse(mission.after.exists())

    def test_after_refuses_itself(self):
        mission = self.create_mission()
        response = self.command(
            "patch", self.detail_url(mission), {"after": [str(mission.external_id)]}
        )
        self.assert_error(response, 409, "cycle", ["after"])

    def test_after_refuses_a_cycle_of_two(self):
        first = self.create_mission()
        second = self.create_mission(after=[first])
        response = self.command(
            "patch", self.detail_url(first), {"after": [str(second.external_id)]}
        )
        self.assert_error(response, 409, "cycle", ["after"])
        first.refresh_from_db()
        self.assertFalse(first.after.exists())

    def test_after_refuses_a_cycle_of_three(self):
        first = self.create_mission()
        second = self.create_mission(after=[first])
        third = self.create_mission(after=[second])
        response = self.command(
            "patch", self.detail_url(first), {"after": [str(third.external_id)]}
        )
        self.assert_error(response, 409, "cycle", ["after"])

    def test_after_ignores_a_deleted_mission_in_the_walk(self):
        own = self.create_mission()
        deleted = self.create_mission(after=[own])
        waiting = self.create_mission(after=[deleted])
        deleted.delete()
        # own -> waiting -> (deleted) -> own would be a cycle, but the deleted link does not count.
        response = self.command(
            "patch", self.detail_url(own), {"after": [str(waiting.external_id)]}
        )
        self.assertEqual(response.status_code, 200, response.data)

    def test_deleted_mission_leaves_the_after_of_others(self):
        first = self.create_mission()
        second = self.create_mission(after=[first])
        self.command("delete", self.detail_url(first))
        response = self.client.get(self.detail_url(second))
        self.assertEqual(response.data["after"], [])

    # Delete

    def test_delete_hides_the_mission_and_keeps_the_row(self):
        mission = self.create_mission()
        response = self.command("delete", self.detail_url(mission))
        self.assertEqual(response.status_code, 204, response.data)
        self.assertEqual(self.client.get(self.list_url).data["count"], 0)
        self.assert_error(
            self.client.get(self.detail_url(mission)), 404, "object_not_found"
        )
        self.assertTrue(Mission.all_objects.get().deleted)

    # Access

    def test_another_user_gets_404_on_every_route(self):
        mission = self.create_mission()
        self.client.force_authenticate(self.create_user(username="someone"))
        url = self.detail_url(mission)
        self.assertEqual(self.client.get(self.list_url).data["count"], 0)
        for response in (
            self.client.get(url),
            self.command("patch", url, {"title": "Mine now"}),
            self.command("delete", url),
            self.command(
                "post",
                self.action_url(mission, "set_days"),
                {"days": [day("2026-12-28")]},
            ),
            self.command(
                "post",
                self.action_url(mission, "record"),
                {"verb": "completed", "occurrence_date": "2026-12-28"},
            ),
        ):
            self.assert_error(response, 404, "object_not_found")
        mission.refresh_from_db()
        self.assertEqual(mission.title, "Catch the ferry")
        self.assertFalse(mission.deleted)
        self.assertFalse(Event.objects.exists())

    def test_signed_out(self):
        self.sign_out()
        mission = self.create_mission()
        url = self.detail_url(mission)
        for response in (
            self.client.get(self.list_url),
            self.client.get(url),
            self.command("post", self.list_url, self.payload),
            self.command("patch", url, {"title": "Mine now"}),
            self.command("delete", url),
            self.command(
                "post",
                self.action_url(mission, "set_days"),
                {"days": [day("2026-12-28")]},
            ),
            self.command(
                "post",
                self.action_url(mission, "record"),
                {"verb": "completed", "occurrence_date": "2026-12-28"},
            ),
        ):
            self.assert_error(response, 401, "not_authenticated")


class SetDaysTest(MissionAPITestBase):
    def setUp(self):
        super().setUp()
        self.mission = self.create_mission(recurrence=DAILY)
        self.url = self.action_url(self.mission, "set_days")

    def test_merges_by_date_and_keeps_the_others(self):
        self.command(
            "post",
            self.url,
            {
                "days": [
                    day("2026-12-28"),
                    day("2026-12-30"),
                ]
            },
        )
        response = self.command(
            "post",
            self.url,
            {
                "days": [
                    day("2026-12-29", "14:00", "14:30"),
                    day("2026-12-28", "08:00", None),
                ]
            },
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            [
                (item["date"], item["window_start"])
                for item in response.data["overrides"]
            ],
            [("2026-12-28", "08:00"), ("2026-12-29", "14:00"), ("2026-12-30", "06:40")],
        )
        self.assertEqual(response.data["id"], str(self.mission.external_id))
        self.assertEqual(
            self.client.get(self.detail_url(self.mission)).data["overrides"],
            response.data["overrides"],
        )

    def test_refuses_a_once_mission(self):
        once = self.create_mission()
        response = self.command(
            "post", self.action_url(once, "set_days"), {"days": [day("2026-12-28")]}
        )
        self.assert_error(response, 400, "validation_error", ["days"])

    def test_refuses_the_same_date_twice(self):
        response = self.command(
            "post",
            self.url,
            {
                "days": [
                    day("2026-12-28"),
                    day("2026-12-28", "08:00"),
                ]
            },
        )
        self.assert_error(response, 400, "validation_error", ["days"])
        self.assertEqual(self.mission.overrides, [])

    def test_refuses_no_days_and_too_many(self):
        self.assert_error(
            self.command("post", self.url, {"days": []}),
            400,
            "validation_error",
            ["days"],
        )
        too_many = [
            day(f"2027-{(i // 28) + 1:02d}-{(i % 28) + 1:02d}") for i in range(63)
        ]
        self.assert_error(
            self.command("post", self.url, {"days": too_many}),
            400,
            "validation_error",
            ["days"],
        )

    def test_a_repeated_command_returns_the_first_answer(self):
        command_id = uuid4()
        first = self.command(
            "post", self.url, {"days": [day("2026-12-28")]}, command_id=command_id
        )
        self.command("post", self.url, {"days": [day("2026-12-29")]})
        again = self.command(
            "post", self.url, {"days": [day("2026-12-30")]}, command_id=command_id
        )
        self.assertEqual(again.status_code, 200, again.data)
        self.assertEqual(again.data, first.data)
        self.assertEqual(
            len(self.client.get(self.detail_url(self.mission)).data["overrides"]), 2
        )


class RecordTest(MissionAPITestBase):
    def setUp(self):
        super().setUp()
        self.mission = self.create_mission(recurrence=DAILY)
        self.url = self.action_url(self.mission, "record")

    def test_all_four_verbs(self):
        for verb in ("started", "arrived", "completed", "skipped"):
            with self.subTest(verb):
                response = self.command(
                    "post", self.url, {"verb": verb, "occurrence_date": "2026-12-28"}
                )
                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual(response.data["verb"], verb)
                self.assertEqual(
                    response.data["mission"], str(self.mission.external_id)
                )
                self.assertEqual(response.data["occurrence_date"], "2026-12-28")
        self.assertEqual(Event.objects.count(), 4)

    def test_a_wrong_verb_is_refused(self):
        for verb in ("created", "done", ""):
            with self.subTest(verb):
                response = self.command(
                    "post", self.url, {"verb": verb, "occurrence_date": "2026-12-28"}
                )
                self.assert_error(response, 400, "validation_error", ["verb"])
        self.assertFalse(Event.objects.exists())

    def test_the_event_holds_the_headers_and_changes_no_row(self):
        before = self.client.get(self.detail_url(self.mission)).data
        response = self.command(
            "post",
            self.url,
            {"verb": "started", "occurrence_date": "2026-12-28"},
            source="voice",
            occurred_at="2026-12-28T06:40:00+05:30",
        )
        self.assertEqual(response.status_code, 200, response.data)
        event = Event.objects.get()
        self.assertEqual(event.source, "voice")
        self.assertEqual(event.occurred_at.isoformat(), "2026-12-28T01:10:00+00:00")
        self.assertEqual(event.mission, self.mission)
        self.assertEqual(self.client.get(self.detail_url(self.mission)).data, before)

    def test_does_not_check_that_the_date_is_an_occurrence(self):
        response = self.command(
            "post", self.url, {"verb": "skipped", "occurrence_date": "1999-01-01"}
        )
        self.assertEqual(response.status_code, 200, response.data)
