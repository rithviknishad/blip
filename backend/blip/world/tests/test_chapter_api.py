from uuid import uuid4

from django.urls import reverse

from blip.utils.tests.base import BlipAPITestBase
from blip.world.models import Chapter, Event, Mission

LANTERN, LENS, SOCKS = (str(uuid4()) for _ in range(3))


def item(name, text, ticked_for=None):
    return {"id": name, "text": text, "ticked_for": ticked_for}


def day(date, start="06:40", end="07:10"):
    return {
        "date": date,
        "window_start": start,
        "window_end": end,
        "cancelled": False,
    }


class ChapterAPITestBase(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        self.list_url = reverse("chapter-list")
        self.payload = {"title": "Lantern weekend", "starts_on": "2027-01-01"}

    def url(self, thing, name="detail"):
        kind = type(thing).__name__.lower()
        return reverse(f"{kind}-{name}", kwargs={"id": thing.external_id})

    def read(self, thing):
        return self.client.get(self.url(thing)).data

    def undo_last(self):
        event = Event.objects.latest("id")
        url = reverse("event-undo", kwargs={"id": event.external_id})
        response = self.command("post", url, {})
        self.assertEqual(response.status_code, 200, response.data)
        return response.data["events"][0]

    def assert_same(self, now, before):
        ignored = {"modified_date": None}
        self.assertEqual({**now, **ignored}, {**before, **ignored})


class ChapterTest(ChapterAPITestBase):
    def test_create_fills_in_the_defaults(self):
        response = self.command("post", self.list_url, self.payload)
        self.assertEqual(response.status_code, 200, response.data)
        chapter = Chapter.objects.get()
        self.assertEqual(
            response.data,
            {
                **self.payload,
                "id": str(chapter.external_id),
                "ends_on": None,
                "focused_at": None,
                "ended_at": None,
                "checklist": [],
                "created_date": response.data["created_date"],
                "modified_date": response.data["modified_date"],
            },
        )
        event = Event.objects.get()
        self.assertEqual((event.verb, event.chapter), ("created", chapter))
        listed = self.client.get(self.list_url).data
        self.assertEqual(listed, {"count": 1, "results": [response.data]})

    def test_update_changes_only_what_was_sent(self):
        chapter = self.create_chapter()
        at = "2027-01-01T09:00:00+05:30"
        response = self.command("patch", self.url(chapter), {"focused_at": at})
        self.assertEqual(response.data["focused_at"], "2027-01-01T03:30:00Z")
        self.assertEqual(response.data["ends_on"], "2027-01-03")
        response = self.command("patch", self.url(chapter), {"ends_on": None})
        self.assertIsNone(response.data["ends_on"])
        self.assertEqual(response.data["focused_at"], "2027-01-01T03:30:00Z")

    def test_wrong_requests(self):
        chapter = self.create_chapter()
        for data, loc in (
            ({"title": " "}, "title"),
            ({"title": None}, "title"),
            ({"starts_on": "2027-01-04"}, "ends_on"),
            ({"ends_on": "2026-12-31"}, "ends_on"),
            ({"status": "running"}, "status"),
            ({"focused_at": "2027-01-01T09:00"}, "focused_at"),
        ):
            with self.subTest(data):
                response = self.command("patch", self.url(chapter), data)
                self.assert_error(response, 400, "validation_error", [loc])

    def test_the_chapter_of_somebody_else(self):
        other = self.create_user(username="other")
        chapter = self.create_chapter(owner=other)
        self.assertEqual(self.client.get(self.list_url).data["count"], 0)
        for response in (
            self.client.get(self.url(chapter)),
            self.command("patch", self.url(chapter), {"title": "Mine"}),
            self.command("delete", self.url(chapter)),
            self.command("post", self.url(chapter, "move"), {"days": 1}),
        ):
            self.assertEqual(response.status_code, 404, response.data)
        mission = self.create_mission()
        response = self.command(
            "patch", self.url(mission), {"chapter": str(chapter.external_id)}
        )
        self.assert_error(response, 400, "validation_error", ["chapter"])

    def test_a_mission_goes_in_and_out(self):
        chapter = self.create_chapter()
        response = self.command(
            "post",
            reverse("mission-list"),
            {
                "title": "Fly a lantern",
                "kind": "exploration",
                "starts_on": "2027-01-02",
                "chapter": str(chapter.external_id),
                "optional": True,
            },
        )
        self.assertEqual(response.data["chapter"], str(chapter.external_id))
        self.assertTrue(response.data["optional"])
        mission = Mission.objects.get()
        # Another change leaves the chapter alone.
        self.command("patch", self.url(mission), {"title": "Fly two lanterns"})
        self.assertEqual(self.read(mission)["chapter"], str(chapter.external_id))
        self.command("patch", self.url(mission), {"chapter": None})
        self.assertIsNone(self.read(mission)["chapter"])
        self.undo_last()
        self.assertEqual(self.read(mission)["chapter"], str(chapter.external_id))

    def test_the_list_of_missions_does_not_query_per_chapter(self):
        for _ in range(3):
            self.create_mission(chapter=self.create_chapter())
        # Two are the savepoint of the request.
        with self.assertNumQueries(5):
            self.client.get(reverse("mission-list"))


class DeleteTest(ChapterAPITestBase):
    def test_its_missions_stay_and_undo_puts_them_back(self):
        chapter, other = self.create_chapter(), self.create_chapter(title="Other")
        inside = [self.create_mission(chapter=chapter) for _ in range(3)]
        outside = self.create_mission()
        response = self.command("delete", self.url(chapter))
        self.assertEqual(response.status_code, 204)
        self.assertEqual(self.client.get(self.url(chapter)).status_code, 404)
        self.assertEqual({self.read(item)["chapter"] for item in inside}, {None})
        # One goes into another chapter, and one away, before it is undone.
        deleted = Event.objects.latest("id")
        moved, gone, kept = inside
        self.command("patch", self.url(moved), {"chapter": str(other.external_id)})
        gone.delete()
        url = reverse("event-undo", kwargs={"id": deleted.external_id})
        response = self.command("post", url, {})
        self.assertEqual(
            response.data["events"][0]["chapter"], str(chapter.external_id)
        )
        self.assertEqual(self.read(moved)["chapter"], str(other.external_id))
        self.assertEqual(self.read(kept)["chapter"], str(chapter.external_id))
        self.assertIsNone(self.read(outside)["chapter"])

    def test_undo_a_create(self):
        self.command("post", self.list_url, self.payload)
        chapter = Chapter.objects.get()
        event = Event.objects.latest("id")
        mission = self.create_mission(chapter=chapter)
        url = reverse("event-undo", kwargs={"id": event.external_id})
        self.assertEqual(self.command("post", url, {}).status_code, 200)
        self.assertEqual(self.client.get(self.list_url).data["count"], 0)
        self.assertIsNone(self.read(mission)["chapter"])

    def test_a_deleted_mission_comes_back_without_a_chapter_that_is_gone(self):
        chapter = self.create_chapter()
        mission = self.create_mission(chapter=chapter)
        self.command("delete", self.url(mission))
        chapter.delete()
        self.undo_last()
        self.assertIsNone(self.read(mission)["chapter"])

    def test_one_undo_takes_back_a_whole_plan(self):
        batch, ids = uuid4(), [str(uuid4()) for _ in range(3)]
        self.command(
            "post", self.list_url, {**self.payload, "id": ids[0]}, batch_id=batch
        )
        for name in ids[1:]:
            response = self.command(
                "post",
                reverse("mission-list"),
                {
                    "id": name,
                    "title": "Hang lanterns",
                    "kind": "main",
                    "starts_on": "2027-01-01",
                    "chapter": ids[0],
                },
                batch_id=batch,
            )
            self.assertEqual(response.status_code, 200, response.data)
        url = reverse(
            "event-undo", kwargs={"id": Event.objects.latest("id").external_id}
        )
        response = self.command("post", url, {"scope": "batch"})
        self.assertEqual(len(response.data["events"]), 3, response.data)
        self.assertFalse(Chapter.objects.exists() or Mission.objects.exists())


class MoveTest(ChapterAPITestBase):
    def setUp(self):
        super().setUp()
        self.chapter = self.create_chapter()
        self.dinner = self.create_mission(
            title="Dinner",
            chapter=self.chapter,
            starts_on="2027-01-01",
            due_on="2027-01-02",
        )
        self.walks = self.create_mission(
            title="Walks",
            chapter=self.chapter,
            starts_on="2027-01-01",
            ends_on="2027-01-03",
            recurrence={"type": "roster"},
            overrides=[day("2027-01-01"), day("2027-01-02", "08:00", "09:00")],
        )
        self.lessons = self.create_mission(
            title="Lessons",
            chapter=self.chapter,
            starts_on="2027-01-01",
            recurrence={"type": "weekly", "every": 1, "days": [5]},
        )
        self.finished = self.create_mission(
            title="Book a room", chapter=self.chapter, starts_on="2026-12-20"
        )
        self.moved = [self.dinner, self.walks, self.lessons]

    def move(self, days, missions=None, **headers):
        chosen = self.moved if missions is None else missions
        ids = [str(mission.external_id) for mission in chosen]
        data = {"days": days, "missions": ids}
        return self.command("post", self.url(self.chapter, "move"), data, **headers)

    def test_everything_moves_as_one_change(self):
        response = self.move(2)
        self.assertEqual(response.status_code, 200, response.data)
        chapter = response.data["chapter"]
        self.assertEqual(
            (chapter["starts_on"], chapter["ends_on"]), ("2027-01-03", "2027-01-05")
        )
        dinner, walks, lessons = response.data["missions"]
        self.assertEqual(
            (dinner["starts_on"], dinner["due_on"], dinner["ends_on"]),
            ("2027-01-03", "2027-01-04", None),
        )
        self.assertEqual(walks["ends_on"], "2027-01-05")
        self.assertEqual(
            walks["overrides"],
            [day("2027-01-03"), day("2027-01-04", "08:00", "09:00")],
        )
        # A Friday stays a Friday.
        self.assertEqual(lessons["recurrence"]["days"], [5])
        self.assertEqual(self.read(self.walks), walks)
        self.assertEqual(self.read(self.finished)["starts_on"], "2026-12-20")
        event = Event.objects.get()
        self.assertEqual((event.verb, event.chapter), ("updated", self.chapter))

    def test_undo_puts_every_day_back_and_keeps_what_changed_since(self):
        before = [self.read(item) for item in [self.chapter, *self.moved]]
        self.move(-3)
        self.undo_last()
        for thing, old in zip([self.chapter, *self.moved], before, strict=True):
            self.assert_same(self.read(thing), old)

        self.move(1)
        event = Event.objects.latest("id")
        self.command("patch", self.url(self.dinner), {"title": "Late dinner"})
        self.command(
            "post", self.url(self.walks, "set-days"), {"days": [day("2027-01-09")]}
        )
        self.command("delete", self.url(self.lessons))
        url = reverse("event-undo", kwargs={"id": event.external_id})
        self.assertEqual(self.command("post", url, {}).status_code, 200)
        dinner = self.read(self.dinner)
        self.assertEqual(
            (dinner["title"], dinner["starts_on"]), ("Late dinner", "2027-01-01")
        )
        self.assertEqual(
            [entry["date"] for entry in self.read(self.walks)["overrides"]],
            ["2027-01-01", "2027-01-02", "2027-01-09"],
        )
        self.assertEqual(self.client.get(self.url(self.lessons)).status_code, 404)

    def test_undo_leaves_a_mission_that_has_left_the_chapter_alone(self):
        self.move(1)
        event = Event.objects.latest("id")
        url = self.url(self.dinner)
        changes = {"chapter": None, "starts_on": "2027-02-01", "due_on": None}
        self.assertEqual(self.command("patch", url, changes).status_code, 200)
        undo = reverse("event-undo", kwargs={"id": event.external_id})
        self.assertEqual(self.command("post", undo, {}).status_code, 200)
        self.assertEqual(self.read(self.dinner)["starts_on"], "2027-02-01")

    def test_the_same_move_twice_is_one_move(self):
        name = uuid4()
        first = self.move(1, command_id=name)
        self.assertEqual(self.move(1, command_id=name).data, first.data)
        self.assertEqual(self.read(self.chapter)["starts_on"], "2027-01-02")

    def test_wrong_requests(self):
        for days, missions, loc in (
            (0, [], "days"),
            (367, [], "days"),
            (1, [self.create_mission()], "missions"),
        ):
            with self.subTest(days=days, missions=missions):
                response = self.move(days, missions)
                self.assert_error(response, 400, "validation_error", [loc])
        self.chapter.ends_on = "9999-12-30"
        self.chapter.save()
        self.assert_error(self.move(9), 400, "validation_error", ["days"])
        self.assertEqual(self.read(self.dinner)["starts_on"], "2027-01-01")


class ChecklistTest(ChapterAPITestBase):
    """The same on a mission and on a chapter, so each test runs on both."""

    def both(self, items):
        yield self.create_chapter(checklist=items)
        yield self.create_mission(checklist=items)

    def tick(self, thing, items, ticked_for="2027-01-01"):
        data = {"items": items, "ticked_for": ticked_for}
        return self.command("post", self.url(thing, "tick"), data)

    def test_a_new_list_has_no_ticks(self):
        sent = [{"id": LENS, "text": " A long lens "}, {"id": SOCKS, "text": "Socks"}]
        for url, payload in (
            (self.list_url, self.payload),
            (
                reverse("mission-list"),
                {"title": "Pack", "kind": "chore", "starts_on": "2027-01-01"},
            ),
        ):
            response = self.command("post", url, {**payload, "checklist": sent})
            self.assertEqual(
                response.data["checklist"],
                [item(LENS, "A long lens"), item(SOCKS, "Socks")],
            )

    def test_ticks_touch_only_their_items(self):
        for thing in self.both([item(LENS, "Lens"), item(SOCKS, "Socks")]):
            self.tick(thing, [LENS])
            response = self.tick(thing, [SOCKS], "2027-01-02")
            self.assertEqual(
                response.data["checklist"],
                [item(LENS, "Lens", "2027-01-01"), item(SOCKS, "Socks", "2027-01-02")],
            )
            response = self.tick(thing, [LENS], None)
            self.assertIsNone(response.data["checklist"][0]["ticked_for"])

    def test_a_new_list_keeps_the_ticks_of_what_stays(self):
        for thing in self.both(
            [item(LENS, "Lens", "2027-01-01"), item(SOCKS, "Socks")]
        ):
            sent = [
                {"id": LANTERN, "text": "Lantern"},
                {"id": LENS, "text": "Big lens"},
            ]
            response = self.command("patch", self.url(thing), {"checklist": sent})
            self.assertEqual(
                response.data["checklist"],
                [item(LANTERN, "Lantern"), item(LENS, "Big lens", "2027-01-01")],
            )

    def test_undo_of_a_new_list_keeps_what_happened_since(self):
        for thing in self.both([item(LENS, "Lens"), item(SOCKS, "Socks")]):
            sent = [
                {"id": LANTERN, "text": "Lantern"},
                {"id": LENS, "text": "Big lens"},
            ]
            self.command("patch", self.url(thing), {"checklist": sent})
            event = Event.objects.latest("id")
            self.tick(thing, [LENS])
            url = reverse("event-undo", kwargs={"id": event.external_id})
            self.assertEqual(self.command("post", url, {}).status_code, 200)
            self.assertEqual(
                self.read(thing)["checklist"],
                [item(LENS, "Lens", "2027-01-01"), item(SOCKS, "Socks")],
            )

    def test_undo_of_a_tick(self):
        for thing in self.both(
            [item(LENS, "Lens", "2027-01-01"), item(SOCKS, "Socks")]
        ):
            self.tick(thing, [LENS, SOCKS], "2027-01-02")
            self.undo_last()
            self.assertEqual(
                self.read(thing)["checklist"],
                [item(LENS, "Lens", "2027-01-01"), item(SOCKS, "Socks")],
            )

    def test_wrong_requests(self):
        for thing in self.both([item(LENS, "Lens")]):
            for sent, loc in (
                ([{"id": LENS, "text": ""}], ["checklist", 0, "text"]),
                ([{"id": LENS, "text": "a" * 121}], ["checklist", 0, "text"]),
                ([{"id": LENS, "text": "A"}, {"id": LENS, "text": "B"}], ["checklist"]),
                ([{"id": str(uuid4()), "text": "A"}] * 101, ["checklist"]),
                (
                    [{**item(LENS, "Lens"), "ticked_for": "2027-01-01"}],
                    ["checklist", 0, "ticked_for"],
                ),
            ):
                with self.subTest(sent=sent[0], loc=loc):
                    response = self.command(
                        "patch", self.url(thing), {"checklist": sent}
                    )
                    self.assert_error(response, 400, "validation_error", loc)
            self.assert_error(
                self.tick(thing, [SOCKS]), 400, "validation_error", ["items"]
            )
            self.assert_error(self.tick(thing, []), 400, "validation_error", ["items"])
