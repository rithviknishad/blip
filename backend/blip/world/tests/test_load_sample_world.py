from datetime import date
from io import StringIO
from unittest.mock import patch

from django.conf import settings
from django.core.management import CommandError, call_command
from django.test import TestCase

from blip.users.models import User
from blip.world.models import Chapter, Mission, Place

FERRY = "20000000-0000-4000-8000-000000000001"
STALL = "20000000-0000-4000-8000-000000000002"


class LoadSampleWorldTest(TestCase):
    def setUp(self):
        self.user = User(username="sample")
        self.user.set_password("a long test password")
        self.user.save()

    def load(self, *extra):
        output = StringIO()
        call_command(
            "load_sample_world", "sample", *extra, stdout=output, stderr=output
        )
        return output.getvalue()

    def test_loads_every_place_and_mission(self):
        output = self.load()
        self.assertIn("Loaded 7 places and 8 missions", output)
        self.assertEqual(Place.objects.filter(owner=self.user).count(), 7)
        self.assertEqual(Mission.objects.filter(owner=self.user).count(), 8)
        self.user.refresh_from_db()
        self.assertEqual(self.user.timezone, "Asia/Kolkata")

    def test_keeps_the_sample_ids_and_links(self):
        self.load()
        ferry = Mission.objects.get(external_id=FERRY)
        stall = Mission.objects.get(external_id=STALL)
        self.assertEqual(ferry.place.name, "Harbour ferry jetty")
        self.assertIsNone(ferry.window_start)
        self.assertEqual(ferry.overrides[0]["window_start"], "06:40")
        self.assertIsNone(ferry.overrides[2]["window_start"])
        self.assertTrue(ferry.overrides[2]["cancelled"])
        self.assertEqual(list(stall.after.all()), [ferry])
        self.assertIsNone(Mission.objects.get(title="Change the water filter").place)

    def test_a_second_account_gets_ids_of_its_own(self):
        self.load()
        second = User(username="second")
        second.set_password("a long test password")
        second.save()
        call_command("load_sample_world", "second", "--new-ids", stdout=StringIO())
        for model in (Place, Mission):
            ids = set(model.objects.values_list("external_id", flat=True))
            self.assertEqual(len(ids), model.objects.count())
            self.assertEqual(
                model.objects.filter(owner__username="second").count(),
                model.objects.filter(owner=self.user).count(),
            )

    def test_starts_moves_every_date(self):
        self.load("--starts", "2027-01-04")
        ferry = Mission.objects.get(external_id=FERRY)
        self.assertEqual(ferry.starts_on, date(2027, 1, 2))
        self.assertEqual(
            [day["date"] for day in ferry.overrides],
            [
                "2027-01-02",
                "2027-01-04",
                "2027-01-05",
                "2027-01-06",
                "2027-01-07",
                "2027-01-08",
            ],
        )
        parcel = Mission.objects.get(title="Post the parcel")
        self.assertEqual(parcel.due_on, date(2027, 1, 4))

    def test_refuses_an_account_with_data(self):
        self.load()
        with self.assertRaisesMessage(CommandError, "already has"):
            self.load()
        self.assertEqual(Mission.objects.filter(owner=self.user).count(), 8)

    def test_refuses_an_unknown_user(self):
        with self.assertRaisesMessage(CommandError, "no user nobody"):
            call_command("load_sample_world", "nobody", stdout=StringIO())

    def test_refuses_production(self):
        with (
            patch.object(settings, "SETTINGS_MODULE", "config.settings.production"),
            self.assertRaisesMessage(CommandError, "never loaded in production"),
        ):
            self.load()
        self.assertFalse(Place.objects.exists())

    def test_with_the_chapter(self):
        self.load("--chapter", "--starts", "2027-01-04")
        chapter = Chapter.objects.get()
        self.assertEqual(
            (chapter.starts_on, chapter.ends_on), (date(2027, 1, 4), date(2027, 1, 6))
        )
        self.assertEqual(chapter.checklist[0]["ticked_for"], "2027-01-04")
        optional = Mission.objects.filter(chapter=chapter, optional=True)
        self.assertEqual(
            [mission.title for mission in optional], ["Sketch the fishing nets"]
        )
        self.assertEqual(Mission.objects.filter(chapter=chapter).count(), 4)
