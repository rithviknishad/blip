from datetime import date, time
from uuid import uuid4

from django.test import SimpleTestCase
from django.utils.dateparse import parse_datetime
from pydantic import ValidationError

from blip.utils.exceptions import InvalidFieldError
from blip.utils.tests.base import BlipAPITestBase
from blip.world.resources.event.spec import (
    EventFilterSpec,
    EventReadSpec,
    RecordSpec,
    UndoSpec,
)
from blip.world.resources.mission.spec import (
    MissionCreateSpec,
    MissionReadSpec,
    MissionUpdateSpec,
    SetDaysSpec,
)

MISSION = {"title": "Post the parcel", "kind": "chore", "starts_on": "2026-12-26"}
WEEKLY = {"type": "weekly", "every": 1, "days": [1, 3]}


class SpecTestMixin:
    def assert_invalid(self, spec, data, loc):
        with self.assertRaises(ValidationError, msg=data) as raised:
            spec.model_validate(data)
        self.assertEqual(raised.exception.errors()[0]["loc"], loc, data)


class MissionSpecTest(SpecTestMixin, SimpleTestCase):
    def test_defaults(self):
        spec = MissionCreateSpec.model_validate(MISSION).model_dump(mode="json")
        self.assertTrue(spec.pop("id"))
        self.assertEqual(
            spec,
            {
                **MISSION,
                "place": None,
                "ends_on": None,
                "due_on": None,
                "window_start": None,
                "window_end": None,
                "recurrence": {"type": "once"},
                "after": [],
                "estimate_minutes": None,
                "notes": "",
                "chapter": None,
                "optional": False,
                "checklist": [],
            },
        )

    def test_recurrence(self):
        for sent, stored in (
            ({"type": "once"}, {"type": "once"}),
            ({"type": "daily"}, {"type": "daily", "every": 1}),
            (
                {"type": "weekly", "every": 2, "days": [5, 1, 5]},
                {"type": "weekly", "every": 2, "days": [1, 5]},
            ),
            (
                {"type": "monthly", "day_of_month": 31},
                {"type": "monthly", "every": 1, "day_of_month": 31},
            ),
            ({"type": "roster"}, {"type": "roster"}),
        ):
            with self.subTest(sent):
                spec = MissionCreateSpec.model_validate({**MISSION, "recurrence": sent})
                dump = spec.model_dump(mode="json")
                self.assertEqual(dump["recurrence"], stored)

    def test_invalid_recurrence(self):
        for recurrence, loc in (
            ({"type": "yearly"}, ()),
            ({"every": 2}, ()),
            ({"type": "once", "every": 2}, ("once", "every")),
            ({"type": "daily", "every": 0}, ("daily", "every")),
            ({"type": "daily", "every": 53}, ("daily", "every")),
            ({"type": "weekly"}, ("weekly", "days")),
            ({"type": "weekly", "days": []}, ("weekly", "days")),
            ({"type": "weekly", "days": [0]}, ("weekly", "days", 0)),
            ({"type": "monthly", "day_of_month": 32}, ("monthly", "day_of_month")),
            ({"type": "roster", "days": [1]}, ("roster", "days")),
        ):
            with self.subTest(recurrence):
                self.assert_invalid(
                    MissionCreateSpec,
                    {**MISSION, "recurrence": recurrence},
                    ("recurrence", *loc),
                )

    def test_invalid_fields(self):
        for change, loc in (
            ({"title": " "}, ("title",)),
            ({"title": "x" * 201}, ("title",)),
            ({"kind": "heist"}, ("kind",)),
            ({"starts_on": "26-12-2026"}, ("starts_on",)),
            ({"starts_on": 1798243200}, ("starts_on",)),
            ({"window_start": "6:40"}, ("window_start",)),
            ({"window_start": "06:40:00"}, ("window_start",)),
            ({"window_end": "24:00"}, ("window_end",)),
            ({"after": [str(uuid4()) for _ in range(11)]}, ("after",)),
            ({"after": ["ferry"]}, ("after", 0)),
            ({"estimate_minutes": 0}, ("estimate_minutes",)),
            ({"estimate_minutes": 1441}, ("estimate_minutes",)),
            ({"overrides": []}, ("overrides",)),  # only through set_days
            ({"status": "done"}, ("status",)),
        ):
            with self.subTest(change):
                self.assert_invalid(MissionCreateSpec, {**MISSION, **change}, loc)

    def test_update_accepts_nothing_and_clears_only_nullable_fields(self):
        self.assertEqual(MissionUpdateSpec.model_validate({}).model_fields_set, set())
        nullable = {
            "place",
            "ends_on",
            "due_on",
            "window_start",
            "window_end",
            "estimate_minutes",
            "chapter",
        }
        for name in MissionUpdateSpec.model_fields:
            with self.subTest(name):
                if name in nullable:
                    spec = MissionUpdateSpec.model_validate({name: None})
                    self.assertEqual(spec.model_fields_set, {name})
                else:
                    self.assert_invalid(MissionUpdateSpec, {name: None}, (name,))

    def test_set_days(self):
        spec = SetDaysSpec.model_validate(
            {
                "days": [
                    {"date": "2026-12-29", "cancelled": True},
                    {"date": "2026-12-28", "window_start": "06:40"},
                ]
            }
        )
        self.assertEqual(
            spec.model_dump(mode="json")["days"],
            [
                {
                    "date": "2026-12-28",
                    "window_start": "06:40",
                    "window_end": None,
                    "cancelled": False,
                },
                {
                    "date": "2026-12-29",
                    "window_start": None,
                    "window_end": None,
                    "cancelled": True,
                },
            ],
        )

    def test_invalid_set_days(self):
        day = {"date": "2026-12-28"}
        many = [{"date": date.fromordinal(739000 + i).isoformat()} for i in range(63)]
        SetDaysSpec.model_validate({"days": many[:62]})
        for days in ([], many, [day, day]):
            self.assert_invalid(SetDaysSpec, {"days": days}, ("days",))


class MissionSpecModelTest(BlipAPITestBase):
    """How the specs meet stored missions."""

    def check(self, spec, data, stored=None):
        spec.model_validate(data).check_dates(stored)

    def assert_refused(self, loc, spec, data, stored=None):
        with self.assertRaises(InvalidFieldError, msg=data) as raised:
            self.check(spec, data, stored)
        self.assertEqual(raised.exception.loc, [loc])

    def test_dates_on_create(self):
        self.check(MissionCreateSpec, {**MISSION, "due_on": "2026-12-26"})
        self.check(
            MissionCreateSpec,
            {**MISSION, "recurrence": WEEKLY, "ends_on": "2027-01-31"},
        )
        for loc, change in (
            ("due_on", {"due_on": "2026-12-25"}),
            ("due_on", {"due_on": "2026-12-28", "recurrence": WEEKLY}),
            ("ends_on", {"ends_on": "2026-12-28"}),
            ("ends_on", {"ends_on": "2026-12-25", "recurrence": WEEKLY}),
        ):
            self.assert_refused(loc, MissionCreateSpec, {**MISSION, **change})

    def test_dates_on_update_use_the_stored_values(self):
        once = self.create_mission(starts_on="2026-12-26", due_on="2026-12-28")
        self.check(MissionUpdateSpec, {"title": "New"}, once)
        self.check(MissionUpdateSpec, {"starts_on": "2026-12-28"}, once)
        self.check(MissionUpdateSpec, {"recurrence": WEEKLY, "due_on": None}, once)
        self.assert_refused(
            "due_on", MissionUpdateSpec, {"starts_on": "2026-12-29"}, once
        )
        self.assert_refused("due_on", MissionUpdateSpec, {"recurrence": WEEKLY}, once)

        weekly = self.create_mission(recurrence=WEEKLY, starts_on="2026-12-28")
        self.check(MissionUpdateSpec, {"ends_on": "2027-01-31"}, weekly)
        self.assert_refused(
            "ends_on", MissionUpdateSpec, {"ends_on": "2020-01-01"}, weekly
        )
        self.assert_refused(
            "due_on", MissionUpdateSpec, {"due_on": "2027-01-31"}, weekly
        )

    def test_changing_to_once_drops_times_for_single_days(self):
        days = [{"date": "2026-12-28", "cancelled": True}]
        roster = self.create_mission(recurrence={"type": "roster"}, overrides=days)
        for data, kept in (
            ({"title": "New"}, days),
            ({"recurrence": {"type": "daily"}}, days),
            ({"recurrence": {"type": "once"}}, []),
        ):
            self.check(MissionUpdateSpec, data, roster)
            MissionUpdateSpec.model_validate(data).de_serialize(roster)
            self.assertEqual(roster.overrides, kept)

    def test_create_and_read(self):
        place, first = self.create_place(), self.create_mission()
        spec = MissionCreateSpec.model_validate(
            {
                **MISSION,
                "id": str(uuid4()),
                "place": str(place.external_id),
                "window_start": "22:00",
                "window_end": "01:00",
                "recurrence": {"type": "daily"},
                "after": [str(first.external_id)],
            }
        )
        mission = spec.de_serialize(owner=self.user)
        self.assertEqual(mission.external_id, spec.id)
        self.assertEqual(mission.starts_on, date(2026, 12, 26))  # a date, not text
        self.assertEqual(mission.window_start, time(22, 0))
        mission.save()
        mission.after.add(first)
        read = MissionReadSpec.serialize(mission).model_dump(mode="json")
        self.assertEqual(
            {name: read[name] for name in spec.model_fields_set},
            spec.model_dump(mode="json", include=spec.model_fields_set),
        )
        self.assertEqual(read["overrides"], [])

    def test_update_changes_only_sent_fields_but_whole_nested_values(self):
        place = self.create_place()
        mission = self.create_mission(place=place, window_start="06:40", notes="Hi")
        update = {"recurrence": {"type": "daily"}, "window_start": None}
        MissionUpdateSpec.model_validate(update).de_serialize(mission)
        self.assertEqual(mission.recurrence, {"type": "daily", "every": 1})
        self.assertIsNone(mission.window_start)
        self.assertEqual(mission.notes, "Hi")
        self.assertEqual(mission.place, place)

        MissionUpdateSpec.model_validate({"place": None}).de_serialize(mission)
        self.assertIsNone(mission.place)

    def test_a_place_must_exist_and_have_the_same_owner(self):
        deleted = self.create_place()
        deleted.delete()
        elsewhere = self.create_place(owner=self.create_user(username="someone"))
        for place in (uuid4(), deleted.external_id, elsewhere.external_id):
            with self.assertRaises(InvalidFieldError) as raised:
                MissionCreateSpec.model_validate(
                    {**MISSION, "place": str(place)}
                ).de_serialize(owner=self.user)
            self.assertEqual(raised.exception.loc, ["place"])


class EventSpecTest(SpecTestMixin, BlipAPITestBase):
    def test_read_hides_what_undo_uses(self):
        mission = self.create_mission()
        first = self.create_event(mission=mission, before={"x": 1}, result={"y": 2})
        undone = self.create_event(verb="undone", mission=mission, reverts=first)
        read = EventReadSpec.serialize(undone).model_dump(mode="json")
        self.assertEqual(read["mission"], str(mission.external_id))
        self.assertEqual(read["reverts"], str(first.external_id))
        self.assertIsNone(read["place"])
        self.assertIsNotNone(parse_datetime(read["occurred_at"]).tzinfo)
        self.assertNotIn("before", read)
        self.assertNotIn("result", read)

    def test_record(self):
        RecordSpec(verb="completed", occurrence_date="2026-12-28")
        self.assert_invalid(
            RecordSpec, {"verb": "undone", "occurrence_date": "2026-12-28"}, ("verb",)
        )
        self.assert_invalid(RecordSpec, {"verb": "started"}, ("occurrence_date",))

    def test_undo_and_filter(self):
        self.assertEqual(UndoSpec().scope, "event")
        self.assert_invalid(UndoSpec, {"scope": "all"}, ("scope",))
        EventFilterSpec(since="2026-12-28T06:40:00+05:30", verb="completed")
        self.assert_invalid(EventFilterSpec, {"since": "2026-12-28"}, ("since",))
        self.assert_invalid(EventFilterSpec, {"mision": str(uuid4())}, ("mision",))
