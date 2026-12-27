from datetime import timedelta
from unittest.mock import Mock, patch
from uuid import uuid4

from django.urls import reverse
from django.utils import timezone

from blip.utils.exceptions import ProviderUnavailableError
from blip.utils.tests.base import BlipAPITestBase
from blip.world.models import Event, Place
from blip.world.undo import RESTORE

PLACE = {"name": "Garden", "latitude": 9.9707, "longitude": 76.27969, "source": "pin"}


class EventAPITestBase(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        self.list_url = reverse("event-list")
        self.places_url = reverse("place-list")

    def place_url(self, place_id):
        return reverse("place-detail", kwargs={"id": place_id})

    def undo(self, event, data=None, **headers):
        url = reverse("event-undo", kwargs={"id": event.external_id})
        return self.command("post", url, data or {}, **headers)

    def newest(self):
        return Event.objects.latest("id")


class EventListTest(EventAPITestBase):
    def ids(self, **query):
        response = self.client.get(self.list_url, query)
        self.assertEqual(response.status_code, 200, response.data)
        return [item["id"] for item in response.data["results"]]

    def test_newest_first_by_when_it_happened(self):
        now = timezone.now()
        late = self.create_event(occurred_at=now)
        # Synced later, but it happened earlier.
        early = self.create_event(occurred_at=now - timedelta(hours=1))
        self.assertEqual(self.ids(), [str(late.external_id), str(early.external_id)])

    def test_filters(self):
        now = timezone.now()
        mission = self.create_mission()
        done = self.create_event(mission=mission, verb="completed", occurred_at=now)
        old = self.create_event(occurred_at=now - timedelta(days=2))
        self.assertEqual(self.ids(mission=mission.external_id), [str(done.external_id)])
        self.assertEqual(self.ids(verb="created"), [str(old.external_id)])
        self.assertEqual(self.ids(since=now.isoformat()), [str(done.external_id)])
        after = (now + timedelta(milliseconds=1)).isoformat()
        self.assertEqual(self.ids(since=after), [])
        self.assertEqual(len(self.ids(limit=1)), 1)

    def test_for_status_leaves_out_old_history(self):
        long_ago = timezone.now() - timedelta(days=50)
        daily = self.create_mission(recurrence={"type": "daily", "every": 1})
        self.create_event(mission=daily, verb="completed", occurred_at=long_ago)
        self.create_event(place=self.create_place(), occurred_at=long_ago)
        # Without this one, an errand done last year would come back as overdue.
        once = self.create_event(
            mission=self.create_mission(), verb="completed", occurred_at=long_ago
        )
        recent = self.create_event(mission=daily, verb="completed")
        self.assertEqual(
            self.ids(for_status="true"),
            [str(recent.external_id), str(once.external_id)],
        )
        self.assertEqual(len(self.ids()), 4)

    def test_counted_leaves_out_what_was_undone_oldest_first(self):
        now = timezone.now()
        mission = self.create_mission()

        def done(hours, verb="completed"):
            at = now - timedelta(hours=hours)
            return self.create_event(mission=mission, verb=verb, occurred_at=at)

        # The order of the hours is not the order in which the server heard of them.
        new, old, undone = done(1), done(500), done(2)
        started = done(3, verb="started")
        self.create_event(verb="undone", mission=mission, reverts=undone)
        query = {"verb": "completed", "counted": "true"}
        self.assertEqual(
            self.ids(**query), [str(old.external_id), str(new.external_id)]
        )
        self.assertEqual(self.ids(**query, limit=1, offset=1), [str(new.external_id)])
        self.assertEqual(
            self.ids(counted="true"),
            [str(old.external_id), str(started.external_id), str(new.external_id)],
        )
        self.assertEqual(
            self.ids(verb="completed", counted="false")[0], str(new.external_id)
        )

    def test_counted_tells_the_kind_also_of_a_deleted_mission(self):
        mission = self.create_mission(kind="exploration")
        self.create_event(mission=mission, verb="completed")
        self.create_event(mission=self.create_mission(kind="main"), verb="completed")
        mission.delete()
        for _ in range(3):
            self.create_event(place=self.create_place())
        with self.assertNumQueries(4):  # two are the savepoint of the request
            response = self.client.get(self.list_url, {"counted": "true"})
        self.assertEqual(
            [item["kind"] for item in response.data["results"]],
            ["exploration", "main", None, None, None],
        )
        self.assertEqual(
            response.data["results"][0]["mission"], str(mission.external_id)
        )
        self.assertNotIn("kind", self.client.get(self.list_url).data["results"][0])

    def test_counted_tells_what_was_optional_in_a_chapter(self):
        chapter = self.create_chapter()
        for fields in (
            {"optional": True, "chapter": chapter},
            {"optional": True},
            {"chapter": chapter},
        ):
            mission = self.create_mission(**fields)
            self.create_event(mission=mission, verb="completed")
        self.create_event(chapter=chapter)
        response = self.client.get(self.list_url, {"counted": "true"})
        self.assertEqual(
            [item["optional"] for item in response.data["results"]],
            [True, False, False, False],
        )

    def test_bad_filters(self):
        names = ("mission", "since", "verb", "for_status", "counted", "unknown")
        for name in names:
            with self.subTest(name):
                response = self.client.get(self.list_url, {name: "?"})
                self.assert_error(response, 400, "validation_error", [name])

    def test_what_stays_on_the_server(self):
        self.command("post", self.places_url, PLACE)
        event = self.client.get(self.list_url).data["results"][0]
        self.assertFalse({"before", "result", "owner"} & set(event))

    def test_does_not_query_per_event(self):
        for _ in range(3):
            self.create_event(place=self.create_place(), mission=self.create_mission())
        with self.assertNumQueries(4):  # two are the savepoint of the request
            self.ids()

    def test_another_user_sees_nothing(self):
        self.create_event()
        self.client.force_authenticate(self.create_user(username="someone"))
        self.assertEqual(self.ids(), [])


class UndoTest(EventAPITestBase):
    def test_undo_a_create(self):
        self.command("post", self.places_url, PLACE)
        created, place = self.newest(), Place.objects.get()
        mission = self.create_mission(place=place)
        response = self.undo(created, source="voice")
        self.assertEqual(response.status_code, 200, response.data)
        [event] = response.data["events"]
        self.assertEqual(event["verb"], "undone")
        self.assertEqual(event["reverts"], str(created.external_id))
        self.assertEqual(event["place"], str(created.place.external_id))
        self.assertEqual(event["source"], "voice")
        self.assertFalse(Place.objects.exists())
        mission.refresh_from_db()
        self.assertIsNone(mission.place)

    def test_undo_an_update_keeps_later_changes_to_other_fields(self):
        place = self.create_place(name="Old", notes="Old", category="shop")
        url = self.place_url(place.external_id)
        self.command("patch", url, {"name": "New", "notes": "New"})
        first = self.newest()
        self.command("patch", url, {"category": "food"})
        self.assertEqual(self.undo(first).status_code, 200)
        place.refresh_from_db()
        self.assertEqual((place.name, place.notes), ("Old", "Old"))
        self.assertEqual(place.category, "food")

    def test_undo_a_delete_brings_back_the_place_and_its_missions(self):
        place = self.create_place()
        mission = self.create_mission(place=place)
        moved = self.create_mission(place=place)
        before = self.client.get(self.place_url(place.external_id)).data
        self.command("delete", self.place_url(place.external_id))
        elsewhere = self.create_place(name="Elsewhere")
        type(moved).objects.filter(pk=moved.pk).update(place=elsewhere)
        response = self.undo(self.newest())
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["events"][0]["place"], str(place.external_id))
        after = self.client.get(self.place_url(place.external_id)).data
        self.assertEqual(
            {**after, "modified_date": None}, {**before, "modified_date": None}
        )
        mission.refresh_from_db()
        moved.refresh_from_db()
        self.assertEqual(mission.place, place)
        self.assertEqual(moved.place, elsewhere)

    def test_undo_a_record_changes_no_row(self):
        mission = self.create_mission()
        event = self.create_event(
            verb="completed", mission=mission, occurrence_date="2026-12-28"
        )
        response = self.undo(event)
        self.assertEqual(response.status_code, 200, response.data)
        [undone] = response.data["events"]
        self.assertEqual(undone["mission"], str(mission.external_id))
        self.assertEqual(undone["occurrence_date"], "2026-12-28")

    def test_undo_happens_once(self):
        self.command("post", self.places_url, PLACE)
        created = self.newest()
        self.undo(created)
        self.assert_error(self.undo(created), 409, "already_undone")
        self.assert_error(self.undo(self.newest()), 409, "already_undone")
        batch = {"scope": "batch"}
        self.assert_error(self.undo(created, batch), 409, "already_undone")
        self.assertEqual(Event.objects.count(), 2)

    def test_a_repeated_undo_returns_the_first_response(self):
        batch_id, command_id = uuid4(), uuid4()
        for name in ("One", "Two"):
            data = {**PLACE, "name": name}
            self.command("post", self.places_url, data, batch_id=batch_id)
        event = self.newest()
        first = self.undo(event, {"scope": "batch"}, command_id=command_id)
        again = self.undo(event, {"scope": "batch"}, command_id=command_id)
        self.assertEqual(again.status_code, 200, again.data)
        self.assertEqual(again.data, first.data)
        self.assertEqual(Event.objects.count(), 4)

    def test_undo_a_batch_newest_first(self):
        batch_id = uuid4()
        created = self.command("post", self.places_url, PLACE, batch_id=batch_id).data
        url = self.place_url(created["id"])
        for name in ("Second", "Third"):
            self.command("patch", url, {"name": name}, batch_id=batch_id)
        self.command("post", self.places_url, {**PLACE, "name": "Not in it"})
        batch = list(Event.objects.filter(batch_id=batch_id).order_by("-id"))
        response = self.undo(batch[-1], {"scope": "batch"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            [event["reverts"] for event in response.data["events"]],
            [str(event.external_id) for event in batch],
        )
        self.assertEqual(Place.objects.get().name, "Not in it")
        self.assertEqual(
            Place.all_objects.get(external_id=created["id"]).name, "Garden"
        )

    def test_a_batch_leaves_out_what_was_undone_alone(self):
        batch_id = uuid4()
        for name in ("One", "Two"):
            data = {**PLACE, "name": name}
            self.command("post", self.places_url, data, batch_id=batch_id)
        one, two = Event.objects.order_by("id")
        self.undo(two)
        response = self.undo(two, {"scope": "batch"})
        self.assertEqual(response.status_code, 200, response.data)
        [event] = response.data["events"]
        self.assertEqual(event["reverts"], str(one.external_id))
        self.assertFalse(Place.objects.exists())

    def test_a_batch_is_undone_completely_or_not_at_all(self):
        batch_id = uuid4()
        self.create_event(mission=self.create_mission(), batch_id=batch_id)
        self.command("post", self.places_url, PLACE, batch_id=batch_id)
        failing = Mock(side_effect=ProviderUnavailableError)
        with patch.dict(RESTORE, {"mission": failing}):  # the second step
            response = self.undo(self.newest(), {"scope": "batch"})
        failing.assert_called_once()
        self.assert_error(response, 503, "provider_unavailable")
        self.assertTrue(Place.objects.exists())
        self.assertFalse(Event.objects.filter(verb="undone").exists())

    def test_bad_requests(self):
        event = self.create_event(verb="completed")
        self.assert_error(
            self.undo(event, {"scope": "all"}), 400, "validation_error", ["scope"]
        )
        self.client.force_authenticate(self.create_user(username="someone"))
        self.assert_error(self.undo(event), 404, "object_not_found")
        self.assertEqual(Event.objects.count(), 1)
