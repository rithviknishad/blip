"""What an agent with a key gets to see, and what it can change (ADR 0027)."""

import json
import re
from io import StringIO
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.core.management import call_command
from django.http import HttpResponse
from django.test import override_settings
from django.urls import get_resolver, reverse
from django.utils import timezone

from blip.ai.tests.test_ai import SNAPSHOT
from blip.area.models import Area
from blip.place_search.providers.fake import FakePlaceSearchProvider
from blip.security.agents import DOORS
from blip.users.tests.test_access_token import AccessTokenTestBase
from blip.world.models import Chapter, Event, Mission, Place

NOTE = "The door code is 4711"
CELL = "10/728/483"
FILE = "areas/10-728-483-20261224.pmtiles"
# What the routes with an ID are asked for. A new route needs a line here.
IDS = {
    "place-detail": lambda: Place.objects.first().external_id,
    "mission-detail": lambda: Mission.objects.first().external_id,
    "chapter-detail": lambda: Chapter.objects.first().external_id,
}


def get_routes(patterns=None):
    """The name of every route that answers GET."""
    for pattern in patterns or get_resolver().url_patterns:
        if hasattr(pattern, "url_patterns"):
            yield from get_routes(pattern.url_patterns)
            continue
        actions = getattr(pattern.callback, "actions", None)
        if "get" in actions if actions else hasattr(pattern.callback.cls, "get"):
            yield pattern.name


class SampleWorldBase(AccessTokenTestBase):
    """The sample world, with a note on everything, an arrival and an area."""

    def setUp(self):
        super().setUp()
        cache.clear()
        call_command(
            "load_sample_world", self.user.username, "--chapter", stdout=StringIO()
        )
        self.user.refresh_from_db()
        Mission.objects.update(notes=NOTE)
        Place.objects.update(notes=NOTE)
        self.place = Place.objects.order_by("id").first()
        self.mission = Mission.objects.filter(place=self.place).first()
        self.arrival = self.create_event(
            verb="arrived",
            mission=self.mission,
            occurrence_date="2026-12-28",
            occurred_at="2026-12-28T01:12:34Z",
            source="gps",
        )
        Area.objects.create(
            owner=self.user,
            cell=CELL,
            name="Harbour city",
            state="ready",
            bytes=14_680_064,
            file=FILE,
            is_home=True,
        )
        self.key = self.make()["token"]
        self.reader = self.make(read_only=True)["token"]

    def send(self, method, url, data=None, **headers):
        headers = {"blip-command-id": str(uuid4()), **headers}
        return self.ask(self.key, method, url, data, **headers)

    def assert_nothing_private(self, response, *others):
        text = response.content.decode()
        spots = Place.all_objects.values_list("latitude", "longitude")
        numbers = {str(number) for spot in spots for number in spot}
        # Also rounded: 9.98 says where somebody lives too.
        numbers |= {
            f"{float(number):.{digits}f}" for number in numbers for digits in (2, 3)
        }
        for secret in (NOTE, CELL, FILE, "arrived", *others):
            self.assertNotIn(secret, text)
        for number in numbers:
            # Not as the end of a longer one: a row made at 19.969 s says nothing.
            self.assertNotRegex(text, rf"(?<!\d){re.escape(number)}")
        # The time of the arrival, and not that a row was made at 01:12 today.
        today = timezone.now().date().isoformat()
        self.assertNotRegex(text, rf"(?<![\d:])(?<!{today}T)01:12")


class SeeingTest(SampleWorldBase):
    def test_no_route_shows_a_position_a_note_or_an_arrival(self):
        """Walks over every GET route of the API, so a new one is looked at too."""
        opened = set()
        for name in get_routes():
            url = reverse(name, args=[IDS[name]()] if name in IDS else [])
            query = "?q=harbour" if name == "place-search-external" else ""
            for key in (self.key, self.reader):
                with self.subTest(name):
                    response = self.ask(key, url=url + query)
                    if name not in DOORS:
                        self.assertEqual(response.status_code, 403)
                        continue
                    self.assertEqual(response.status_code, 200, response.content)
                    opened.add(name)
                    if DOORS[name].public:
                        continue
                    self.assert_nothing_private(response, str(self.arrival.external_id))
        reads = {name for name, door in DOORS.items() if "GET" in door.methods}
        writes_only = {
            "mission-set-days",
            "mission-record",
            "mission-tick",
            "chapter-move",
            "chapter-tick",
            "event-undo",
            "ai-command",
        }
        self.assertEqual(opened, reads - writes_only)
        self.assertEqual(
            [name for name, door in DOORS.items() if door.public],
            ["place-search-external"],
        )

    def test_a_position_is_found_however_it_is_written(self):
        """So that the check above can't pass by luck either."""
        latitude = float(self.place.latitude)
        for text in (
            json.dumps({"near": latitude}),
            json.dumps(f"{latitude:.2f},76"),
            f"at {latitude:.3f}",
            f"[{latitude:.4f}]",
            '"2001-02-03T01:12:34Z"',  # only the times of today may look like one
            '"01:12"',
        ):
            with self.subTest(text), self.assertRaises(AssertionError):
                self.assert_nothing_private(HttpResponse(text))
        today = timezone.now().date().isoformat()
        for text in (f"{today}T18:08:1{latitude}Z", f"{today}T01:12:19.98Z"):
            with self.subTest(text):
                self.assert_nothing_private(HttpResponse(text))

    def test_the_app_sees_everything(self):
        """The same answers with a sign-in, so that the test above can't pass by luck."""
        shown = "".join(
            self.client.get(reverse(name)).content.decode()
            for name in ("place-list", "mission-list", "event-list", "area-list")
        )
        for text in (NOTE, CELL, FILE, "arrived", str(self.place.latitude)):
            self.assertIn(text, shown)

    def test_null_stands_for_what_is_left_out(self):
        Mission.objects.filter(pk=self.mission.pk).update(notes="")
        url = reverse("place-detail", args=[self.place.external_id])
        place = self.ask(self.key, url=url).json()
        for name in ("latitude", "longitude", "notes", "source"):
            self.assertIsNone(place[name])
        self.assertEqual(place["name"], self.place.name)
        # An empty note says that there is none.
        url = reverse("mission-detail", args=[self.mission.external_id])
        self.assertEqual(self.ask(self.key, url=url).json()["notes"], "")

    def test_the_answers_to_a_write_are_the_same(self):
        place = reverse("place-detail", args=[self.place.external_id])
        mission = reverse("mission-detail", args=[self.mission.external_id])
        days = reverse("mission-set-days", args=[self.mission.external_id])
        for method, url, body in (
            ("patch", place, {"name": "Jetty"}),
            ("patch", mission, {"title": "Ferry"}),
            ("post", days, {"days": [{"date": "2026-12-29", "cancelled": True}]}),
            (
                "post",
                reverse("place-list"),
                {"name": "New", "latitude": 1.234567, "longitude": 2, "source": "osm"},
            ),
        ):
            with self.subTest(url):
                command = {"blip-command-id": str(uuid4())}
                first = self.send(method, url, body, **command)
                again = self.send(method, url, body, **command)
                self.assertEqual(first.status_code, 200, first.content)
                self.assertEqual(again.json(), first.json())
                self.assert_nothing_private(first)
                self.assert_nothing_private(again)
        # What is stored for undo is whole.
        self.assertEqual(
            Event.objects.latest("id").result["body"]["latitude"], 1.234567
        )

    def test_no_filter_finds_an_arrival(self):
        undone = self.create_event(
            verb="undone", mission=self.mission, reverts=self.arrival
        )
        Event.objects.filter(pk=undone.pk).update(occurred_at=timezone.now())
        for query in ("", "?verb=arrived", "?verb=undone", "?for_status=true"):
            with self.subTest(query):
                response = self.ask(self.key, url=reverse("event-list") + query)
                self.assertEqual(response.json(), {"count": 0, "results": []})
        url = reverse("event-undo", args=[self.arrival.external_id])
        self.assertEqual(self.send("post", url, {}).status_code, 404)

    def test_the_search_finds_its_own_middle(self):
        url = reverse("place-search-external") + "?q=lantern"
        search = FakePlaceSearchProvider().search
        with patch.object(
            FakePlaceSearchProvider, "search", side_effect=search
        ) as asked:
            results = self.ask(self.key, url=url).json()["results"]
            self.client.get(url)  # the app: it says where to look, or nobody does
            self.ask(self.key, url=f"{url}&near=1.0,2.0")
            Place.objects.all().delete()
            self.ask(self.key, url=f"{url}s")
        near = [call.args[1] for call in asked.call_args_list]
        self.assertEqual(near, [(10.0, 76.3), None, (1.0, 2.0), None])
        # They are on the public map, and saving one needs its position.
        self.assertEqual(results[0]["latitude"], 9.9712)


class ChangingTest(SampleWorldBase):
    def test_every_write_is_by_an_agent(self):
        url = reverse("mission-detail", args=[self.mission.external_id])
        for source in ("form", "gps", "agent"):
            response = self.send(
                "patch", url, {"title": source}, **{"blip-source": source}
            )
            self.assertEqual(response.status_code, 200, response.content)
        sources = Event.objects.filter(verb="updated").values_list("source", flat=True)
        self.assertEqual(set(sources), {"agent"})
        self.command("patch", url, {"title": "Mine"}, source="map")
        self.assertEqual(Event.objects.latest("id").source, "map")

    def test_a_key_does_not_wipe_what_it_cant_see(self):
        place = reverse("place-detail", args=[self.place.external_id])
        mission = reverse("mission-detail", args=[self.mission.external_id])
        for url, body in (
            (place, {"notes": ""}),
            (place, {"notes": "Mine now"}),
            (place, {"latitude": 1}),
            (place, {"name": "Jetty", "longitude": 2}),
            (mission, {"notes": ""}),
        ):
            with self.subTest(body):
                response = self.send("patch", url, body)
                self.assertEqual(response.status_code, 400, response.content)
                error = response.json()["errors"][0]
                self.assertEqual(error["loc"], [list(body)[-1]])
                self.assertIn("The person can do it in the app", error["msg"])
        # What it reads is null, and sending that back is refused too.
        for name in ("latitude", "longitude", "notes"):
            self.assertEqual(self.send("patch", place, {name: None}).status_code, 400)
        before = Place.objects.values().get(pk=self.place.pk)
        self.assertEqual(self.send("patch", place, {"name": "Jetty"}).status_code, 200)
        after = Place.objects.values().get(pk=self.place.pk)
        self.assertEqual(
            {name for name in before if before[name] != after[name]},
            {"name", "modified_date", "updated_by_id"},
        )
        self.assertEqual(Mission.objects.get(pk=self.mission.pk).notes, NOTE)

    def test_a_key_writes_a_note_where_there_is_none(self):
        Mission.objects.filter(pk=self.mission.pk).update(notes="")
        url = reverse("mission-detail", args=[self.mission.external_id])
        response = self.send("patch", url, {"notes": "Bring the tickets"})
        self.assertEqual(response.status_code, 200, response.content)
        undo = reverse("event-undo", args=[Event.objects.latest("id").external_id])

        # The person adds to it, so taking it back would lose their words.
        self.command("patch", url, {"notes": "Bring the tickets, and " + NOTE})
        self.assertEqual(self.send("post", undo, {}).status_code, 400)
        self.assertIn(NOTE, Mission.objects.get(pk=self.mission.pk).notes)

        Mission.objects.filter(pk=self.mission.pk).update(notes="Bring the tickets")
        self.assertEqual(self.send("post", undo, {}).status_code, 200)
        self.assertEqual(Mission.objects.get(pk=self.mission.pk).notes, "")

    def test_undoing_an_update_of_the_person(self):
        url = reverse("place-detail", args=[self.place.external_id])
        for body, allowed in (
            ({"notes": "New words"}, False),
            ({"latitude": 9.5, "longitude": 76.5}, False),
            ({"name": "Old jetty"}, True),
        ):
            with self.subTest(body):
                self.command("patch", url, body)
                event = Event.objects.latest("id")
                undo = reverse("event-undo", args=[event.external_id])
                response = self.send("post", undo, {})
                status = 200 if allowed else 400
                self.assertEqual(response.status_code, status, response.content)
                if not allowed:
                    self.place.refresh_from_db()
                    for name, value in body.items():
                        self.assertEqual(getattr(self.place, name), value)
                    self.assertEqual(self.command("post", undo, {}).status_code, 200)

    def test_a_deleted_place_comes_back_whole(self):
        url = reverse("place-detail", args=[self.place.external_id])
        self.assertEqual(self.send("delete", url).status_code, 204)
        undo = reverse("event-undo", args=[Event.objects.latest("id").external_id])
        self.assertEqual(self.send("post", undo, {}).status_code, 200)
        place = Place.objects.get(pk=self.place.pk)
        self.assertEqual(place.notes, NOTE)
        self.assertEqual(place.latitude, self.place.latitude)

    def test_a_key_cant_arrive(self):
        url = reverse("mission-record", args=[self.mission.external_id])
        body = {"verb": "arrived", "occurrence_date": "2026-12-28"}
        self.assertEqual(self.send("post", url, body).status_code, 400)
        self.assertEqual(self.command("post", url, body).status_code, 200)

    def test_the_monthly_limit_holds_for_a_key_too(self):
        """The one paid route that it opens. The month starts by a timezone it can't set."""
        body = {"text": "Water the plants", "snapshot": SNAPSHOT, "source": "text"}
        url = reverse("ai-command")
        self.assertEqual(self.send("post", url, body).status_code, 200)
        with override_settings(BLIP_MONTHLY_LIMIT=0):
            response = self.send("post", url, body)
        self.assert_error(response, 429, "spending_limit")

    def test_an_area_only_by_its_name(self):
        """And the answer is the same whether that ground was unlocked already or not."""
        url = reverse("area-by-name")
        body = {"name": "lantern"}
        refused = self.ask(self.reader, "post", url, body)
        self.assertEqual(refused.status_code, 403)
        self.assertEqual(Area.objects.count(), 1)

        first = self.send("post", url, body)
        self.assertEqual(first.status_code, 200, first.content)
        # Its middle is in the cell of the home area, and an edge is near.
        cells = set(Area.objects.values_list("cell", flat=True))
        self.assertEqual(cells, {CELL, "10/729/483"})
        again = self.send("post", url, body)
        self.assertEqual(again.json(), first.json())
        self.assertEqual(set(first.json()), {"name", "address"})
        for response in (first, again):
            self.assertNotIn("10/72", response.content.decode())
            self.assert_nothing_private(response)
        # Not by the name of a saved place, which would say roughly where it is.
        body = {"name": self.place.name}
        self.assertEqual(self.send("post", url, body).status_code, 404)

    def test_what_a_key_cant_see_or_change_at_all(self):
        area = reverse("area-detail", args=[Area.objects.get().external_id])
        for method, url, body in (
            ("patch", reverse("user-me"), {"timezone": "Asia/Tokyo"}),
            ("get", reverse("area-list"), None),
            ("post", reverse("area-list"), {"cell": "10/1/2"}),
            ("post", reverse("area-list"), {"cell": CELL}),
            ("patch", area, {"name": "Mine"}),
            ("delete", area, None),
            ("post", reverse("voice-session"), None),
            ("post", reverse("voice-speak"), {"text": "Hello"}),
            ("post", reverse("ai-brief"), {}),
        ):
            with self.subTest(url):
                response = self.send(method, url, body)
                self.assertEqual(response.status_code, 403)
                self.assertEqual(
                    json.loads(response.content)["errors"][0]["type"],
                    "permission_denied",
                )
        self.user.refresh_from_db()
        self.assertEqual(self.user.timezone, "Asia/Kolkata")
        self.assertEqual(Area.objects.get().name, "Harbour city")
