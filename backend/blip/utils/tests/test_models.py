from blip.utils.tests.base import BlipAPITestBase
from blip.world.models import Mission, Place


class SoftDeleteTest(BlipAPITestBase):
    def test_deleting_keeps_the_row(self):
        for delete in (Place.delete, lambda place: Place.objects.all().delete()):
            with self.subTest(delete):
                place = self.create_place()
                delete(place)
                self.assertFalse(Place.objects.exists())
                kept = Place.all_objects.get(pk=place.pk)
                self.assertTrue(kept.deleted)
                self.assertGreater(kept.modified_date, place.created_date)

    def test_links_skip_deleted_rows(self):
        first = self.create_mission()
        second = self.create_mission(after=[first])
        first.delete()
        self.assertFalse(second.after.exists())
        Mission.all_objects.filter(pk=first.pk).update(deleted=False)
        self.assertEqual(second.after.get(), first)

    def test_deleting_the_user_removes_everything(self):
        self.create_mission(place=self.create_place()).delete()
        self.user.delete()
        self.assertFalse(Mission.all_objects.exists())
        self.assertFalse(Place.all_objects.exists())
