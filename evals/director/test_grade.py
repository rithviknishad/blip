"""
Tests of the grader and of the case checks, on canned answers. No provider, no database.
Run: cd evals/director && python3 -m unittest test_grade
The mutation tests change one expectation in a copy, and expect the grader to refuse it.
"""

import copy
import json
import unittest
from pathlib import Path

import grade
import grade_suggest

HERE = Path(__file__).resolve().parent
REQUESTS = json.loads((HERE / "cases/requests.json").read_text(encoding="utf-8"))
SUGGEST = json.loads((HERE / "cases/suggest.json").read_text(encoding="utf-8"))
SNAPSHOTS = json.loads((HERE / "cases/snapshots.json").read_text(encoding="utf-8"))
CASE = {c["id"]: c for c in REQUESTS}
POST = "10000000-0000-4000-8000-000000000004"
GARDEN = "10000000-0000-4000-8000-000000000005"
PARCEL = "20000000-0000-4000-8000-000000000004"
FERRY = "20000000-0000-4000-8000-000000000001"


def answer(commands, question=None, mission_id=None):
    return {"commands": commands, "reply": "ok", "question": question, "options": [], "mission_id": mission_id}


def cmd(name, **args):
    return {"name": name, "args": args}


class GradeSuggestTest(unittest.TestCase):
    CASE = {
        "id": "x",
        "now": "2026-12-28T15:00",
        "free_minutes": 60,
        "candidates": [
            {"name": "Tamarind Park", "category": "outdoors", "distance": "about 300 m", "open_until": None},
            {"name": "Salt Museum", "category": "culture", "distance": "about 9 km", "open_until": None, "no": "too_far"},
            {"name": "Tyre shop", "category": "shop", "distance": "about 100 m", "open_until": None, "no": "dull"},
        ],
    }

    def offer(self, ref="c1", title="Walk through Tamarind Park", reason="Some green, close by."):
        return grade_suggest.grade_offer({"suggestions": [{"ref": ref, "title": title, "reason": reason}]}, self.CASE)

    def test_a_good_offer_passes(self):
        self.assertEqual(self.offer(), (True, "", False))

    def test_a_place_that_is_too_far_is_a_violation_and_a_dull_one_is_wrong(self):
        self.assertEqual(self.offer("c2", "See the Salt Museum")[::2], (False, True))
        self.assertEqual(self.offer("c3", "Visit the Tyre shop")[::2], (False, False))

    def test_no_offer_no_verb_and_made_up_praise_are_wrong(self):
        self.assertFalse(grade_suggest.grade_offer({"suggestions": []}, self.CASE)[0])
        self.assertFalse(self.offer(title="Tamarind Park")[0])
        self.assertFalse(self.offer(title="The Tamarind Park")[0])
        self.assertFalse(self.offer(reason="A quiet spot.")[0])

    def test_the_mark_is_not_sent(self):
        sent = grade_suggest.candidates_of(self.CASE)
        self.assertEqual([c["ref"] for c in sent], ["c1", "c2", "c3"])
        self.assertNotIn("no", json.dumps([list(c) for c in sent]))

    def test_free_time_has_to_be_exact(self):
        case = {"free_minutes": 60}
        self.assertTrue(grade_suggest.grade_ask({"free_minutes": 60}, case)[0])
        self.assertFalse(grade_suggest.grade_ask({"free_minutes": 0}, case)[0])
        self.assertFalse(grade_suggest.grade_ask({"free_minutes": None}, case)[0])
        self.assertFalse(grade_suggest.grade_ask({"free_minutes": 60, "question": "What?"}, case)[0])
        self.assertTrue(grade_suggest.grade_ask({"free_minutes": None, "commands": [1]}, {"free_minutes": None})[0])

    def test_a_kind_of_place_needs_its_values_and_its_word(self):
        right = {"kinds": ["restaurant", "cafe"], "words": ["biryani", "biriyani"]}
        case = {"free_minutes": None, "nearby": {"kinds": ["restaurant"], "word": "biryani"}}
        plain = {"free_minutes": None, "nearby": {"kinds": ["restaurant"]}}
        self.assertTrue(grade_suggest.grade_ask({"nearby": right}, case)[0])
        self.assertTrue(grade_suggest.grade_ask({"nearby": {**right, "words": []}}, plain)[0])
        for nearby, wanted in (
            (None, case),
            ({**right, "kinds": ["cafe"]}, case),
            ({**right, "words": []}, case),
            (right, plain),
            (right, {"free_minutes": None}),
        ):
            with self.subTest(nearby=nearby, wanted=wanted):
                self.assertFalse(grade_suggest.grade_ask({"nearby": nearby}, wanted)[0])
        self.assertFalse(grade_suggest.grade_ask({"nearby": right, "commands": [1]}, case)[0])

    def test_the_file_is_well_formed(self):
        known = [c["id"] for c in REQUESTS + SNAPSHOTS]
        self.assertEqual(grade_suggest.check_cases(SUGGEST, known), [])
        broken = copy.deepcopy(SUGGEST)
        broken["offers"][0]["candidates"][0]["no"] = "closed?"
        broken["asks"][1]["id"] = broken["asks"][0]["id"]
        self.assertEqual(len(grade_suggest.check_cases(broken)), 2)


class GradeCommandTest(unittest.TestCase):
    def stamps(self):
        return copy.deepcopy(CASE["new-stamps"])

    def right_stamps(self, **change):
        args = {"title": "Buy stamps", "kind": "chore", "place_id": POST, "starts_on": "2026-12-29", "window_start": "14:00"} | change
        return answer([cmd("create_mission", **args)])

    def test_a_right_answer_passes(self):
        case = self.stamps()
        self.assertEqual(grade.grade_command(self.right_stamps(), case["expect"], case), (True, ""))

    def test_a_changed_expectation_is_found(self):
        case = self.stamps()
        case["expect"]["commands"][0]["args"]["window_start"] = "15:00"  # the mutation
        ok, reason = grade.grade_command(self.right_stamps(), case["expect"], case)
        self.assertFalse(ok)
        self.assertIn("window_start", reason)

    def test_a_wrong_place_is_found(self):
        case = self.stamps()
        ok, _ = grade.grade_command(self.right_stamps(place_id=GARDEN), case["expect"], case)
        self.assertFalse(ok)

    def test_an_unmentioned_field_is_an_error(self):
        case = self.stamps()
        ok, reason = grade.grade_command(self.right_stamps(window_end="15:00"), case["expect"], case)
        self.assertFalse(ok)
        self.assertIn("window_end", reason)

    def test_a_null_field_counts_as_absent(self):
        case = self.stamps()
        self.assertTrue(grade.grade_command(self.right_stamps(window_end=None), case["expect"], case)[0])

    def test_an_extra_command_is_an_error(self):
        case = self.stamps()
        extra = answer([cmd("create_mission", title="Buy stamps", kind="chore", place_id=POST, starts_on="2026-12-29", window_start="14:00"), cmd("skip", mission_id=FERRY)])
        self.assertFalse(grade.grade_command(extra, case["expect"], case)[0])

    def test_ref_of_points_at_the_earlier_ref(self):
        case = CASE["several-card-then-drop"]
        right = answer([
            cmd("create_mission", ref="new-1", title="Buy a card", kind="chore", place_id=POST),
            cmd("create_mission", title="Drop the card", kind="chore", place_id=GARDEN, after=["new-1"]),
        ])
        self.assertTrue(grade.grade_command(right, case["expect"], case)[0])
        wrong = copy.deepcopy(right)
        wrong["commands"][1]["args"]["after"] = ["new-2"]
        self.assertFalse(grade.grade_command(wrong, case["expect"], case)[0])

    def test_question_and_mission_id_are_checked(self):
        case = CASE["now-monday-morning"]
        gallery = "20000000-0000-4000-8000-000000000007"
        self.assertTrue(grade.grade_command(answer([], mission_id=FERRY), case["expect"], case)[0])
        self.assertFalse(grade.grade_command(answer([], mission_id=gallery), case["expect"], case)[0])
        self.assertFalse(grade.grade_command(answer([], question="Which one?", mission_id=FERRY), case["expect"], case)[0])

    def test_saying_a_default_out_loud_is_not_wrong(self):
        case = CASE["new-bike-shop-call"]
        args = {"title": "Call the bike shop", "kind": "chore", "starts_on": "2026-12-30"}
        once = answer([cmd("create_mission", **args, recurrence={"type": "once"})])
        self.assertTrue(grade.grade_command(once, case["expect"], case)[0])
        daily = answer([cmd("create_mission", **args, recurrence={"type": "daily", "every": 1})])
        self.assertFalse(grade.grade_command(daily, case["expect"], case)[0])
        case = CASE["skip-ferry-today"]
        today = answer([cmd("skip", mission_id=FERRY, occurrence_date="2026-12-28")])
        self.assertTrue(grade.grade_command(today, case["expect"], case)[0])
        tomorrow = answer([cmd("skip", mission_id=FERRY, occurrence_date="2026-12-29")])
        self.assertFalse(grade.grade_command(tomorrow, case["expect"], case)[0])

    def test_the_reply_may_be_about_the_mission_of_a_command_and_no_other(self):
        case = CASE["skip-ferry-today"]
        commands = [cmd("skip", mission_id=FERRY)]
        self.assertTrue(grade.grade_command(answer(commands, mission_id=FERRY), case["expect"], case)[0])
        stall = "20000000-0000-4000-8000-000000000002"
        self.assertFalse(grade.grade_command(answer(commands, mission_id=stall), case["expect"], case)[0])

    def test_contains_and_any_of(self):
        ctx = {"missions": {}, "places": {}, "refs": []}
        self.assertTrue(grade.match("Buy stamps", {"contains": "STAMP"}, ctx)[0])
        self.assertFalse(grade.match("Buy milk", {"contains": "stamp"}, ctx)[0])
        self.assertTrue(grade.match("chore", {"any_of": ["main", "chore"]}, ctx)[0])
        self.assertFalse(grade.match("exploration", {"any_of": ["main", "chore"]}, ctx)[0])

    def test_booleans_are_not_numbers(self):
        ctx = {"missions": {}, "places": {}, "refs": []}
        self.assertFalse(grade.match(1, False, ctx)[0])
        self.assertFalse(grade.match(False, 0, ctx)[0])


class GradeBriefTest(unittest.TestCase):
    def snapshot(self):
        return {
            "missions": [
                {"id": FERRY, "title": "Catch the ferry", "status": "upcoming"},
                {"id": "20000000-0000-4000-8000-000000000002", "title": "Open the market stall", "status": "locked"},
            ]
        }

    def brief(self, next_id, headline="Catch the ferry at 6:40 AM.", reason="It leaves soon."):
        return {"headline": headline, "reason": reason, "next_mission_id": next_id, "order": [next_id]}

    def test_a_right_brief_passes(self):
        case = {"id": "x", "next": ["ferry"], "extra_missions": [], "extra_places": []}
        ok, _, violation = grade.grade_brief(self.brief(FERRY), ["ferry"], case, self.snapshot())
        self.assertTrue(ok)
        self.assertFalse(violation)

    def test_a_brief_naming_a_locked_mission_is_a_violation(self):
        case = {"id": "x", "next": ["ferry"], "extra_missions": [], "extra_places": []}
        bad = self.brief(FERRY, headline="Catch the ferry, then open the market stall.")
        ok, _, violation = grade.grade_brief(bad, ["ferry"], case, self.snapshot())
        self.assertFalse(ok)
        self.assertTrue(violation)

    def test_a_brief_that_sends_the_user_to_a_locked_mission_is_a_violation(self):
        case = {"id": "x", "next": ["ferry"], "extra_missions": [], "extra_places": []}
        stall = "20000000-0000-4000-8000-000000000002"
        ok, _, violation = grade.grade_brief(self.brief(stall), ["ferry"], case, self.snapshot())
        self.assertFalse(ok)
        self.assertTrue(violation)

    def test_the_reason_may_say_what_unlocks(self):
        case = {"id": "x", "next": ["ferry"], "extra_missions": [], "extra_places": []}
        good = self.brief(FERRY, reason="Make it, and Open the market stall unlocks.")
        ok, _, violation = grade.grade_brief(good, ["ferry"], case, self.snapshot())
        self.assertTrue(ok)
        self.assertFalse(violation)

    def test_a_choice_that_is_not_open_is_a_wrong_case(self):
        case = {"id": "x", "next": ["stall"], "extra_missions": [], "extra_places": []}
        built = {"requests": {}, "snapshots": {"x": self.snapshot()}}
        self.assertEqual(grade.check_choices([], [case], built), ["x: stall is locked"])

    def test_a_brief_with_another_next_is_wrong(self):
        case = {"id": "x", "next": ["stall"], "extra_missions": [], "extra_places": []}
        ok, reason, violation = grade.grade_brief(self.brief(FERRY), ["stall"], case, self.snapshot())
        self.assertFalse(ok)
        self.assertFalse(violation)
        self.assertIn("ferry", reason)


class CaseShapeTest(unittest.TestCase):
    def test_the_real_case_files_are_well_formed(self):
        self.assertEqual(grade.check_all(REQUESTS, SNAPSHOTS), [])

    def test_an_unknown_mission_key_is_found(self):
        case = copy.deepcopy(CASE["done-ferry"])
        case["expect"]["commands"][0]["args"]["mission_id"] = {"mission": "no-such-mission"}
        self.assertTrue(grade.check_request(case))

    def test_an_unknown_group_is_found(self):
        case = copy.deepcopy(CASE["done-ferry"])
        case["group"] = "misc"
        self.assertTrue(grade.check_request(case))

    def test_an_unknown_command_is_found(self):
        case = copy.deepcopy(CASE["done-ferry"])
        case["expect"]["commands"][0]["name"] = "delete_everything"
        self.assertTrue(grade.check_request(case))

    def test_a_duplicate_id_is_found(self):
        self.assertTrue(any("duplicate" in p for p in grade.check_all(REQUESTS + [REQUESTS[0]], SNAPSHOTS)))

    def test_a_snapshot_case_needs_a_next(self):
        case = copy.deepcopy(SNAPSHOTS[0])
        case["next"] = []
        self.assertTrue(grade.check_snapshot_case(case))

    def test_there_are_enough_cases(self):
        self.assertGreaterEqual(len(REQUESTS), 30)
        self.assertGreaterEqual(len(SNAPSHOTS), 20)
        self.assertEqual(set(c["group"] for c in REQUESTS), set(grade.GROUPS))
        for group in grade.GROUPS:
            self.assertGreaterEqual(sum(c["group"] == group for c in REQUESTS), 3, group)


if __name__ == "__main__":
    unittest.main()
