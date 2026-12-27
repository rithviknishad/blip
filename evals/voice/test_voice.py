"""
Tests of the phrases, the count of wrong words, the sound and the rules for the user's own
recordings. No provider, no network, no database.
Run: python3 -I -m unittest discover -s evals/voice -p test_voice.py
"""

import copy
import io
import math
import tempfile
import unittest
from array import array
from contextlib import redirect_stdout
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import phrases
import run
import sound
from providers import RATE
from words import words_of, wrong_words

PHRASES = phrases.load()


class PhrasesTest(unittest.TestCase):
    def broken(self, change):
        """What is said about a copy of the phrases with one mistake in it."""
        copied = copy.deepcopy(PHRASES)
        change(copied)
        return "\n".join(phrases.check(copied))

    def test_every_phrase_has_the_right_shape(self):
        self.assertEqual(phrases.check(PHRASES), [])

    def test_each_mistake_is_found(self):
        def set_on_first(**fields):
            return lambda copied: copied[0].update(fields)

        for change, said in (
            (set_on_first(spoken="Buy stamps tomorrow after 2."), "numbers are written in words"),
            (set_on_first(language="ml"), "letters do not fit"),
            (set_on_first(language="fr"), "letters do not fit"),
            (set_on_first(id="En stamps"), "an ID is small letters"),
            (set_on_first(id="en-stamps--again"), "an ID is small letters"),
            (set_on_first(id=PHRASES[1]["id"]), "duplicate ID"),
            (set_on_first(note="more"), "it needs exactly"),
            (set_on_first(events=[{"mission": "ferry"}]), "keys are mission, verb"),
            (set_on_first(expect={"commands": [{"name": "make_tea", "args": {}}]}), "make_tea"),
            (set_on_first(expect={"commands": [{"name": "skip", "args": {"mission_id": {"mission": "tea"}}}]}), "no mission 'tea'"),
            (lambda copied: copied.pop(), "at least 14"),
        ):
            with self.subTest(said):
                self.assertIn(said, self.broken(change))

    def test_every_command_and_every_kind_of_time_is_needed(self):
        for word, said in (("undo", "for the command undo"), ("list_missions", "for the command list_missions")):
            keep = [p for p in PHRASES if word not in str(p["expect"])]
            self.assertIn(said, "\n".join(phrases.check(keep)))
        keep = [p for p in PHRASES if "week" not in p["spoken"] and "ആഴ്ച " not in p["spoken"]]
        self.assertIn("no phrase says a whole week", phrases.check(keep))


class WordsTest(unittest.TestCase):
    def test_what_is_written_in_another_way_is_not_wrong(self):
        for said, heard in (
            ("Thursday and Friday two p.m.", "Thursday and Friday, 2:00 PM."),
            ("at seven fifteen in the morning", "At 7:15 in the morning."),
            ("രാവിലെ പത്തു മണിക്ക് ശേഷം", "രാവിലെ 10:00 മണിക്ക് ശേഷം"),
            ("ആറു മണിക്ക് മുൻപ്", "ആറുമണിക്ക് മുൻപ്."),
            ("Friday-ലെ ferry", "ഫ്രൈഡേയിലെ ഫെറി"),
            ("evening night market-ൽ vegetables", "ഈവനിംഗ് നൈറ്റ് മാർക്കറ്റിൽ വെജിറ്റബിൾസ്"),
            ("Sunrise Cycles-ൽ", "സൺറൈസ് സൈക്കിൾസിൽ"),
            ("മുൻപ്", "മുന്\u200dപ്"),
        ):
            with self.subTest(said):
                self.assertEqual(wrong_words(said, heard)[0], 0, (words_of(said), words_of(heard)))

    def test_mistakes_are_counted(self):
        for said, heard, wrong in (
            ("Wednesday off", "Wednesday half", 1),
            ("Take that back", "Take back", 1),
            ("Take that back", "Take that back now", 1),
            ("Take that back", "", 3),
            ("ferry done", "ഫെറി ഡം", 1),
            ("വിത്ത് നടണം", "മീറ്റ് നടത്താം", 2),
        ):
            with self.subTest(heard):
                self.assertEqual(wrong_words(said, heard)[0], wrong)


class SoundTest(unittest.TestCase):
    def voice(self, seconds):
        return array("h", (int(9000 * math.sin(i / 10)) for i in range(int(seconds * RATE)))).tobytes()

    def test_the_end_of_speech_is_where_the_silence_starts(self):
        quiet = bytes(RATE)  # half a second
        self.assertAlmostEqual(sound.end_of_speech(quiet + self.voice(1) + quiet), 1.5, delta=0.1)
        self.assertEqual(sound.end_of_speech(b""), 0)

    def test_the_street_is_3_db_below_the_voice_and_goes_on_after_it(self):
        voice = array("h", self.voice(2))
        street = array("h", sound.on_the_street(voice.tobytes(), "one"))
        self.assertEqual(len(street), len(voice) + sound.TAIL * RATE)
        noise = [s - v for s, v in zip(street, [*voice, *[0] * (sound.TAIL * RATE)], strict=True)]
        level = [math.sqrt(sum(s * s for s in part) / len(part)) for part in (voice, noise)]
        self.assertAlmostEqual(20 * math.log10(level[0] / level[1]), 3, delta=0.2)
        self.assertEqual(street, array("h", sound.on_the_street(voice.tobytes(), "one")))
        self.assertNotEqual(street, array("h", sound.on_the_street(voice.tobytes(), "two")))


class OwnRecordingsTest(unittest.TestCase):
    def test_a_folder_in_a_repo_is_refused(self):
        for folder in (phrases.ROOT, phrases.HERE, phrases.HERE / "../voice"):
            self.assertIn("outside of the repo", run.own_folder_problem(folder))
        with tempfile.TemporaryDirectory() as folder:
            self.assertIsNone(run.own_folder_problem(Path(folder)))
            inside = Path(folder, "repo/voice")
            inside.mkdir(parents=True)
            Path(folder, "repo/.git").write_text("gitdir: elsewhere")  # as in a worktree
            self.assertIn("outside of the repo", run.own_folder_problem(inside))
        self.assertIn("--recordings", run.own_folder_problem(None))
        self.assertIn("--recordings", run.own_folder_problem(Path(folder)))

    def test_a_reason_holds_no_words(self):
        said = "Meet Somebody"
        for reason, kept in (
            (f"command 0 create_mission args: title: wanted text containing 'seed', got {said!r}", "command 0 create_mission args: title"),
            (f"command 0 create_mission args: notes is not wanted, got {said!r}", "command 0 create_mission args: notes"),
            (f"command 0 save_place args: category: none of [null] (wanted absent, got {said!r})", "command 0 save_place args: category"),
            (f"question: wanted text containing 'sunrise', got {said!r}", "question"),
            ("commands ['skip'], wanted ['undo']", "commands ['skip'], wanted ['undo']"),
            ("heard nothing (TimeoutError)", "heard nothing (TimeoutError)"),
        ):
            self.assertEqual(run.without_words(reason), kept)

    def test_a_file_is_found_by_the_phrase_it_is_named_after(self):
        with tempfile.TemporaryDirectory() as folder:
            for name in ("en-chores.m4a", "en-chores--again.wav", "en-take-me.txt", "holiday.m4a"):
                Path(folder, name).touch()
            args = SimpleNamespace(set="own", recordings=Path(folder))
            with redirect_stdout(io.StringIO()) as printed:
                found = run.find_recordings(args, PHRASES)
        self.assertEqual([(p["id"], f.name) for p, f in found], [("en-chores", "en-chores--again.wav"), ("en-chores", "en-chores.m4a")])
        self.assertIn(f"no recording of {len(PHRASES) - 1} phrases", printed.getvalue())


class ReportTest(unittest.TestCase):
    def test_what_was_not_run_counts_as_wrong(self):
        result = {
            "id": "en-chores", "language": "en", "right": True, "reason": "", "sentences": 1, "wrong_words": 0,
            "words": 4, "text_after": 0.8, "command_after": 3.1, "cost": 0.001,
        }  # fmt: skip
        args = SimpleNamespace(provider="live", limit=0.5)
        with redirect_stdout(io.StringIO()) as printed:
            self.assertEqual(run.report([result], 2, Decimal("0.5"), args), 0.5)
        self.assertIn("STOPPED at the limit: 1 recordings not run", printed.getvalue())


if __name__ == "__main__":
    unittest.main()
