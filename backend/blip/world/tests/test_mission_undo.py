from datetime import date
from uuid import uuid4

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


class MissionUndoTest(BlipAPITestBase):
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
        return reverse(f"mission-{name}", kwargs={"id": mission.external_id})

    def undo(self, event, data=None, **headers):
        url = reverse("event-undo", kwargs={"id": event.external_id})
        return self.command("post", url, data or {}, **headers)

    def newest(self):
        return Event.objects.latest("id")

    def read(self, mission):
        return self.client.get(self.detail_url(mission)).data

    def test_undo_a_create(self):
        response = self.command("post", self.list_url, self.payload)
        created = self.newest()
        mission = Mission.objects.get()
        undone = self.undo(created, source="voice")
        self.assertEqual(undone.status_code, 200, undone.data)
        [event] = undone.data["events"]
        self.assertEqual(event["verb"], "undone")
        self.assertEqual(event["reverts"], str(created.external_id))
        self.assertEqual(event["mission"], str(mission.external_id))
        self.assertEqual(event["source"], "voice")
        self.assertEqual(self.client.get(self.list_url).data["count"], 0)
        self.assertTrue(Mission.all_objects.get().deleted)
        self.assertEqual(response.status_code, 200)

    def test_undo_a_delete_brings_it_back_with_its_links(self):
        first = self.create_mission()
        mission = self.create_mission(after=[first], notes="Keep")
        before = self.read(mission)
        self.command("delete", self.detail_url(mission))
        response = self.undo(self.newest())
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data["events"][0]["mission"], str(mission.external_id)
        )
        self.assertEqual(
            {**self.read(mission), "modified_date": None},
            {**before, "modified_date": None},
        )

    def test_undo_a_delete_clears_a_place_that_is_gone(self):
        place = self.create_place()
        mission = self.create_mission(place=place)
        self.command("delete", self.detail_url(mission))
        deleted = self.newest()
        self.command(
            "delete", reverse("place-detail", kwargs={"id": place.external_id})
        )
        response = self.undo(deleted)
        self.assertEqual(response.status_code, 200, response.data)
        mission.refresh_from_db()
        self.assertIsNone(mission.place)
        self.assertFalse(mission.deleted)

    def test_undo_an_update_keeps_a_later_change_to_another_field(self):
        mission = self.create_mission(title="Old", notes="Old", estimate_minutes=20)
        self.command(
            "patch", self.detail_url(mission), {"title": "New", "notes": "New"}
        )
        first = self.newest()
        self.command("patch", self.detail_url(mission), {"estimate_minutes": 45})
        response = self.undo(first)
        self.assertEqual(response.status_code, 200, response.data)
        mission.refresh_from_db()
        self.assertEqual((mission.title, mission.notes), ("Old", "Old"))
        self.assertEqual(mission.estimate_minutes, 45)

    def test_undo_an_after_change(self):
        first = self.create_mission()
        mission = self.create_mission()
        self.command(
            "patch", self.detail_url(mission), {"after": [str(first.external_id)]}
        )
        response = self.undo(self.newest())
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.read(mission)["after"], [])

    def test_undo_a_place_change_when_that_place_is_gone(self):
        place = self.create_place()
        mission = self.create_mission(place=place)
        self.command("patch", self.detail_url(mission), {"place": None})
        self.command(
            "delete", reverse("place-detail", kwargs={"id": place.external_id})
        )
        response = self.undo(self.newest())
        self.assertEqual(response.status_code, 200, response.data)
        mission.refresh_from_db()
        self.assertIsNone(mission.place)

    def test_undo_a_place_change_when_that_place_still_exists(self):
        place = self.create_place()
        mission = self.create_mission(place=place)
        self.command("patch", self.detail_url(mission), {"place": None})
        self.undo(self.newest())
        mission.refresh_from_db()
        self.assertEqual(mission.place, place)

    def test_undo_set_days_after_a_later_set_days_on_another_date(self):
        mission = self.create_mission(recurrence=DAILY)
        url = reverse("mission-set-days", kwargs={"id": mission.external_id})
        self.command("post", url, {"days": [day("2026-12-28")]})
        earlier = self.newest()
        self.command("post", url, {"days": [day("2026-12-29", "14:00", "14:30")]})
        response = self.undo(earlier)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            [
                (entry["date"], entry["window_start"])
                for entry in self.read(mission)["overrides"]
            ],
            [("2026-12-29", "14:00")],
        )

    def test_undo_a_change_to_once_brings_back_the_days(self):
        mission = self.create_mission(recurrence=DAILY)
        url = reverse("mission-set-days", kwargs={"id": mission.external_id})
        self.command("post", url, {"days": [day("2026-12-28"), day("2026-12-29")]})
        before = self.read(mission)
        self.command(
            "patch", self.detail_url(mission), {"recurrence": {"type": "once"}}
        )
        self.assertEqual(self.read(mission)["overrides"], [])
        self.undo(self.newest())
        after = self.read(mission)
        self.assertEqual(after["recurrence"], DAILY)
        self.assertEqual(after["overrides"], before["overrides"])

    def test_undo_a_completion_changes_no_row(self):
        mission = self.create_mission(recurrence=DAILY)
        before = self.read(mission)
        url = reverse("mission-record", kwargs={"id": mission.external_id})
        self.command(
            "post", url, {"verb": "completed", "occurrence_date": "2026-12-28"}
        )
        response = self.undo(self.newest())
        self.assertEqual(response.status_code, 200, response.data)
        [event] = response.data["events"]
        self.assertEqual(event["occurrence_date"], "2026-12-28")
        self.assertEqual(self.read(mission), before)

    def test_undo_a_batch_of_four_commands(self):
        batch_id = uuid4()
        created = self.command(
            "post",
            self.list_url,
            {**self.payload, "recurrence": DAILY},
            batch_id=batch_id,
        ).data
        url = reverse("mission-detail", kwargs={"id": created["id"]})
        self.command("patch", url, {"title": "Renamed"}, batch_id=batch_id)
        set_days_url = reverse("mission-set-days", kwargs={"id": created["id"]})
        self.command(
            "post", set_days_url, {"days": [day("2026-12-28")]}, batch_id=batch_id
        )
        record_url = reverse("mission-record", kwargs={"id": created["id"]})
        self.command(
            "post",
            record_url,
            {"verb": "started", "occurrence_date": "2026-12-28"},
            batch_id=batch_id,
        )
        self.assertEqual(Event.objects.filter(batch_id=batch_id).count(), 4)
        response = self.undo(self.newest(), {"scope": "batch"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(len(response.data["events"]), 4)
        self.assertEqual(self.client.get(self.list_url).data["count"], 0)
        self.assertTrue(Mission.all_objects.get().deleted)

    def test_an_undo_that_would_make_a_cycle_changes_nothing(self):
        first = self.create_mission()
        second = self.create_mission()
        # first waits for second, then that link is removed.
        self.command(
            "patch", self.detail_url(first), {"after": [str(second.external_id)]}
        )
        self.command("patch", self.detail_url(first), {"after": []})
        removed = self.newest()
        # Now second waits for first. This is allowed, because first waits for nothing.
        self.command(
            "patch", self.detail_url(second), {"after": [str(first.external_id)]}
        )
        events = Event.objects.count()
        response = self.undo(removed)
        self.assert_error(response, 409, "cycle")
        self.assertEqual(Event.objects.count(), events)
        self.assertEqual(self.read(first)["after"], [])
        self.assertEqual(self.read(second)["after"], [str(first.external_id)])
        self.assertFalse(Event.objects.filter(verb="undone").exists())

    def test_undo_set_days_after_a_change_to_once_puts_no_days_back(self):
        mission = self.create_mission(recurrence=DAILY)
        url = reverse("mission-set-days", kwargs={"id": mission.external_id})
        self.command("post", url, {"days": [day("2026-12-28")]})
        self.command("post", url, {"days": [day("2026-12-28", "08:00", "08:30")]})
        earlier = self.newest()
        self.command(
            "patch", self.detail_url(mission), {"recurrence": {"type": "once"}}
        )
        response = self.undo(earlier)
        self.assertEqual(response.status_code, 200, response.data)
        mission.refresh_from_db()
        self.assertEqual(mission.recurrence, {"type": "once"})
        self.assertEqual(mission.overrides, [])

    def test_undo_that_leaves_dates_that_do_not_fit_is_refused(self):
        mission = self.create_mission(starts_on=date(2026, 12, 26))
        self.command("patch", self.detail_url(mission), {"recurrence": DAILY})
        change = self.newest()
        self.command("patch", self.detail_url(mission), {"ends_on": "2027-01-05"})
        before = Event.objects.count()
        response = self.undo(change)
        self.assert_error(response, 400, "validation_error", ["ends_on"])
        self.assertEqual(Event.objects.count(), before)
        mission.refresh_from_db()
        self.assertEqual(mission.recurrence, DAILY)
        self.assertEqual(str(mission.ends_on), "2027-01-05")

    def test_undo_a_delete_does_not_bring_back_a_link_that_was_cleared(self):
        target = self.create_mission()
        waiting = self.create_mission(after=[target])
        self.command("delete", self.detail_url(target))
        deleted = self.newest()
        self.command("patch", self.detail_url(waiting), {"after": []})
        response = self.undo(deleted)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.read(waiting)["after"], [])

    def test_undo_a_delete_that_would_make_a_cycle_is_refused(self):
        root = self.create_mission()
        middle = self.create_mission(after=[root])
        last = self.create_mission(after=[middle])
        self.command("delete", self.detail_url(middle))
        deleted = self.newest()
        # Waiting for `last` is allowed: the deleted middle does not count.
        self.command("patch", self.detail_url(root), {"after": [str(last.external_id)]})
        events = Event.objects.count()
        self.assert_error(self.undo(deleted), 409, "cycle")
        self.assertEqual(Event.objects.count(), events)
        self.assertTrue(Mission.all_objects.get(pk=middle.pk).deleted)
