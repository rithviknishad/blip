from datetime import timedelta

from django.utils import timezone

from blip.utils.tests.base import BlipAPITestBase
from blip.voice.words import words_for


class WordsTest(BlipAPITestBase):
    def words(self):
        return words_for(self.user)

    def test_places_come_first_then_the_longer_words_of_titles(self):
        self.create_place(name="Spice market", aliases=["stall", "market"])
        self.create_mission(title="Post the parcel (by 6:40)!")
        self.assertEqual(
            self.words(), ["Spice market", "stall", "market", "Post", "parcel"]
        )

    def test_the_newest_come_first(self):
        self.create_place(name="Spice market")
        self.create_place(name="Community garden")
        self.assertEqual(self.words(), ["Community garden", "Spice market"])

    def test_a_word_has_at_most_20_characters(self):
        self.create_place(name="a" * 20, aliases=["b" * 21])
        self.create_mission(title="c" * 21)
        self.assertEqual(self.words(), ["a" * 20])

    def test_a_word_is_given_once(self):
        self.create_place(name="Market", aliases=["market"])
        self.create_mission(title="Market MARKET run")
        self.assertEqual(self.words(), ["Market"])

    def test_at_most_50_words(self):
        for i in range(6):
            aliases = [f"alias {i} {j}" for j in range(10)]
            self.create_place(name=f"Place {i}", aliases=aliases)
        words = self.words()
        self.assertEqual(len(words), 50)
        self.assertEqual(words[0], "Place 5")

    def test_no_word_holds_a_coordinate(self):
        place = self.create_place(
            name="9.98388, 76.27284",
            aliases=["76.27284 E", "9° 59' N", "Jetty"],
            notes="At 9.98388",
        )
        self.create_mission(title="Meet at 9.98388N,76.27284E", place=place)
        self.assertEqual(self.words(), ["Jetty", "Meet"])

    def test_words_in_malayalam_stay_whole(self):
        self.create_mission(title="പാർസൽ അയക്കുക")
        self.assertEqual(self.words(), ["പാർസൽ", "അയക്കുക"])

    def test_nothing_of_another_user(self):
        other = self.create_user(username="other")
        self.create_place(owner=other)
        self.create_mission(owner=other)
        self.assertEqual(self.words(), [])

    def test_a_mission_that_is_over_gives_no_words(self):
        for verb in ("completed", "skipped"):
            mission = self.create_mission(title=f"Title {verb}")
            self.record(mission, verb)
        yesterday = timezone.now().date() - timedelta(days=1)
        self.create_mission(title="Ended", recurrence={"type": "daily", "every": 1})
        self.create_mission(
            title="Past",
            recurrence={"type": "daily", "every": 1},
            starts_on=yesterday,
            ends_on=yesterday,
        )
        self.assertEqual(self.words(), ["Ended"])

    def test_a_mission_that_goes_on_keeps_its_words(self):
        undone = self.create_mission(title="Undone")
        event = self.record(undone, "completed")
        self.create_event(verb="undone", mission=undone, reverts=event)
        started = self.create_mission(title="Started")
        self.record(started, "started")
        daily = self.create_mission(
            title="Daily", recurrence={"type": "daily", "every": 1}
        )
        self.record(daily, "completed")
        moved = self.create_mission(title="Moved")
        self.record(moved, "completed")
        moved.starts_on += timedelta(days=7)
        moved.save()
        self.assertEqual(self.words(), ["Moved", "Daily", "Started", "Undone"])

    def record(self, mission, verb):
        return self.create_event(
            verb=verb, mission=mission, occurrence_date=mission.starts_on
        )
