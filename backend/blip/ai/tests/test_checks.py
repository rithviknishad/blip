"""One test for each row of the contract's table, each with a neighbour that passes."""

from django.test import SimpleTestCase

from blip.ai.checks import Refused, check_brief, check_command
from blip.ai.schemas import COMMAND_SCHEMA
from blip.ai.spec import CommandName, SnapshotSpec
from blip.ai.tests.fixtures import (
    DONE,
    FERRY,
    FESTIVAL,
    GALLERY,
    MARKET,
    PLACE,
    SKIPPED,
    answer,
    brief,
    command,
    snapshot,
)

FOOD = {"what": "food places", "kinds": ["restaurant", "cafe"], "words": []}


class CommandChecksTest(SimpleTestCase):
    def check(self, data, snap=None):
        spec = SnapshotSpec.model_validate(snap or snapshot())
        return check_command(data, spec, "request")

    def test_shape_is_checked_and_a_good_one_passes(self):
        bad = answer()
        del bad["reply"]
        with self.assertRaises(Refused):
            self.check(bad)
        self.assertEqual(self.check(answer()).reply, "Done.")

    def test_every_command_of_the_contract_may_be_proposed(self):
        """What the model is offered and then refused can never work."""
        offered = COMMAND_SCHEMA["properties"]["commands"]["items"]["oneOf"]
        self.assertEqual(
            [name.value for name in CommandName],
            [command["properties"]["name"]["const"] for command in offered],
        )
        trip = [
            command("create_mission", title="Lisbon", kind="main"),
            command("unlock_area", place_name="Lisbon"),
        ]
        self.assertEqual(len(self.check(answer(trip)).commands), 2)

    def test_an_unknown_mission_id_is_refused(self):
        bad = answer(
            [command("complete", mission_id="20000000-0000-4000-8000-0000000000ff")]
        )
        with self.assertRaises(Refused):
            self.check(bad)
        self.assertEqual(
            len(self.check(answer([command("complete", mission_id=FERRY)])).commands), 1
        )

    def test_a_ref_counts_only_after_it_is_made(self):
        made_first = answer(
            [
                command("create_mission", title="Post", kind="chore", ref="new-1"),
                command(
                    "create_mission", title="See", kind="exploration", after=["new-1"]
                ),
            ]
        )
        self.assertEqual(len(self.check(made_first).commands), 2)
        used_first = answer(
            [
                command(
                    "create_mission", title="See", kind="exploration", after=["new-1"]
                ),
                command("create_mission", title="Post", kind="chore", ref="new-1"),
            ]
        )
        with self.assertRaises(Refused):
            self.check(used_first)

    def test_a_chapter_has_to_be_there_or_to_be_made_first(self):
        def adding(chapter):
            return command(
                "create_mission", title="Dinner", kind="main", chapter_id=chapter
            )

        trip = command("create_chapter", title="Lisbon trip", ref="new-1")
        for good in (
            [adding(FESTIVAL)],
            [adding(None)],
            [trip, adding("new-1")],
            [command("update_mission", mission_id=GALLERY, chapter_id=None)],
            [command("move_chapter", chapter_id=FESTIVAL, days=1)],
        ):
            with self.subTest(good):
                self.assertEqual(len(self.check(answer(good)).commands), len(good))
        for bad in (
            [adding(GALLERY)],
            [adding("new-1"), trip],
            [command("delete_chapter", chapter_id=FERRY)],
        ):
            with self.subTest(bad), self.assertRaises(Refused):
                self.check(answer(bad))

    def test_an_item_has_to_be_on_the_list(self):
        def ticking(*items, **owner):
            return answer([command("tick_items", items=list(items), **owner)])

        good = ticking("warm jacket", " Paper lanterns", chapter_id=FESTIVAL)
        self.assertEqual(len(self.check(good).commands), 1)
        for bad in (
            ticking("Jacket", chapter_id=FESTIVAL),
            ticking("Warm jacket", mission_id=FERRY),
            ticking("Warm jacket"),
        ):
            with self.subTest(bad), self.assertRaises(Refused):
                self.check(bad)

    def test_a_place_id_must_be_a_place(self):
        with self.assertRaises(Refused):
            self.check(answer([command("save_place", name="X", place_id=FERRY)]))
        self.check(answer([command("save_place", name="X", place_id=PLACE)]))

    def test_non_latin_letters_are_refused_unless_the_word_is_in_the_snapshot(self):
        with self.assertRaises(Refused):
            self.check(
                answer([command("create_mission", title="ചന്തയിൽ പോകണം", kind="chore")])
            )
        self.check(answer([command("save_place", name="ചന്ത", place_id=MARKET)]))
        self.check(answer(reply="Café, Ferry 6:40 AM"))

    def test_a_finished_mission_can_only_be_undone(self):
        with self.assertRaises(Refused):
            self.check(answer([command("complete", mission_id=DONE)]))
        with self.assertRaises(Refused):
            self.check(answer([command("skip", mission_id=SKIPPED)]))
        self.check(
            answer(
                [
                    command(
                        "undo",
                    )
                ]
            )
        )

    def test_the_list_of_a_finished_mission_is_for_its_next_turn(self):
        snap = snapshot()
        done = next(mission for mission in snap["missions"] if mission["id"] == DONE)
        done["checklist"] = [{"text": "Ticket", "ticked": False}]
        tick = answer([command("tick_items", mission_id=DONE, items=["Ticket"])])
        self.check(tick, snap)

    def test_a_question_comes_alone_or_with_one_place_search(self):
        question = {"question": "Where is the jetty?", "reply": "", "options": []}
        with self.assertRaises(Refused):
            self.check(
                answer(
                    [command("create_mission", title="Post", kind="chore")],
                    **question,
                )
            )
        self.check(answer([command("find_place", query="jetty")], **question))

    def test_undo_takes_no_event_id_from_the_ai(self):
        with self.assertRaises(Refused):
            self.check(
                answer(
                    [command("undo", event_id="20000000-0000-4000-8000-0000000000aa")]
                )
            )
        self.check(answer([command("undo")]))

    def test_an_answer_with_nothing_in_it_is_refused(self):
        with self.assertRaises(Refused):
            self.check(answer(reply=""))
        self.check(answer(reply="Nothing to change."))
        self.check(answer(reply="") | {"free_minutes": 60})
        self.check(answer(reply="") | {"nearby": FOOD})

    def test_free_time_is_a_number_of_minutes_and_may_be_left_out(self):
        self.assertIsNone(self.check(answer()).free_minutes)
        for minutes in (None, 0, 60):
            with self.subTest(minutes):
                data = answer() | {"free_minutes": minutes}
                self.assertEqual(self.check(data).free_minutes, minutes)
        for minutes in (-1, 1441, "an hour"):
            with self.subTest(minutes), self.assertRaises(Refused):
                self.check(answer() | {"free_minutes": minutes})

    def test_a_kind_of_place_has_the_words_of_the_map_and_may_be_left_out(self):
        self.assertIsNone(self.check(answer()).nearby)
        self.assertIsNone(self.check(answer() | {"nearby": None}).nearby)
        special = FOOD | {"what": "biryani places", "words": ["biryani", "biriyani"]}
        for nearby in (FOOD, special):
            with self.subTest(nearby["what"]):
                found = self.check(answer() | {"nearby": nearby}).nearby
                self.assertEqual(found.model_dump(), nearby)
        for change in (
            {"kinds": []},
            {"kinds": ["amenity=restaurant"]},
            {"kinds": ["Fast food"]},
            {"what": ""},
            {"what": "x" * 41},
            {"words": ["a", "b", "c", "d", "e"]},
            {"near": "9.97,76.28"},
            # The app shows it, and nothing on the screen is in another script.
            {"what": "ഹോട്ടലുകൾ"},
        ):
            with self.subTest(change), self.assertRaises(Refused):
                self.check(answer() | {"nearby": FOOD | change})

    def test_the_mission_the_reply_is_about_must_be_in_the_snapshot(self):
        with self.assertRaises(Refused):
            self.check(
                answer(reply="Ok.", mission_id="20000000-0000-4000-8000-0000000000ff")
            )
        self.check(answer(reply="Ok.", mission_id=GALLERY))


class BriefChecksTest(SimpleTestCase):
    def check(self, data, snap=None):
        spec = SnapshotSpec.model_validate(snap or snapshot())
        return check_brief(data, spec)

    def test_a_brief_without_a_reason_is_refused(self):
        bad = brief()
        del bad["reason"]
        with self.assertRaises(Refused):
            self.check(bad)

    def test_a_complete_brief_passes_the_shape_check(self):
        self.assertEqual(str(self.check(brief()).next_mission_id), FERRY)

    def test_the_next_mission_must_be_open(self):
        with self.assertRaises(Refused):
            self.check(brief(next_mission_id=DONE))
        with self.assertRaises(Refused):
            self.check(brief(next_mission_id=None))
        self.check(brief(next_mission_id=GALLERY))

    def test_the_headline_is_at_most_90_characters(self):
        with self.assertRaises(Refused):
            self.check(brief(headline="x" * 91))
        self.check(brief(headline="x" * 90))

    def test_the_reason_is_at_most_140_characters(self):
        with self.assertRaises(Refused):
            self.check(brief(reason="x" * 141))
        self.check(brief(reason="x" * 140))

    def test_a_clock_time_must_be_in_the_snapshot(self):
        with self.assertRaises(Refused):
            self.check(brief(headline="Ferry at 9:00 PM."))
        with self.assertRaises(Refused):
            self.check(brief(headline="Ferry at 18:40."))
        self.check(brief(headline="Ferry at 6:40 AM."))
        self.check(brief(headline="Ferry at 06:40."))

    def test_twelve_hour_forms_in_any_case_and_spacing_are_checked(self):
        for text in ("6:40 pm", "6:40PM", "6:40 p.m.", "6:40 Pm"):
            with self.subTest(text), self.assertRaises(Refused):
                self.check(brief(headline=f"Ferry at {text}."))
        for text in ("6:40 am", "6:40AM", "6:40 a.m."):
            with self.subTest(text):
                self.check(brief(headline=f"Ferry at {text}."))

    def test_a_12_hour_time_must_be_in_the_snapshot(self):
        for text in ("9 pm", "9PM", "9 p.m."):
            with self.subTest(text), self.assertRaises(Refused):
                self.check(brief(headline=f"Ferry at {text}."))
        with self.assertRaises(Refused):
            self.check(brief(headline="Ferry at 6 am."))
        self.check(brief(headline="Ferry at 7:10 am."))

    def test_a_word_that_starts_like_a_time_is_not_one(self):
        self.check(brief(headline="Ferry at 6 amazing pace."))

    def test_a_clock_time_with_meridiem_is_not_read_as_24_hours(self):
        self.check(brief(headline="Ferry at 6:40 AM."))
        with self.assertRaises(Refused):
            self.check(brief(headline="Ferry at 6:40 PM."))

    def test_the_next_mission_must_be_in_the_snapshot(self):
        with self.assertRaises(Refused):
            self.check(brief(next_mission_id="20000000-0000-4000-8000-0000000000ff"))
        self.assertEqual(str(self.check(brief()).next_mission_id), FERRY)

    def test_a_day_must_be_the_day_of_the_next_mission(self):
        with self.assertRaises(Refused):
            self.check(brief(headline="Ferry on Friday at 6:40 AM."))
        self.check(brief(headline="Ferry on Monday at 6:40 AM."))

    def test_tomorrow_is_allowed_only_when_the_mission_is_tomorrow(self):
        with self.assertRaises(Refused):
            self.check(brief(headline="Ferry tomorrow at 6:40 AM."))
        tomorrow = snapshot(
            missions=[
                {
                    **snapshot()["missions"][0],
                    "starts_at": "2026-12-29T06:40",
                    "ends_at": "2026-12-29T07:10",
                }
            ]
        )
        self.check(brief(headline="Ferry tomorrow at 6:40 AM."), tomorrow)

    def test_the_brief_is_in_latin_letters(self):
        with self.assertRaises(Refused):
            self.check(brief(headline="ഫെറി"))

    def test_a_name_from_the_snapshot_may_stay_in_its_script(self):
        self.check(brief(headline="Ferry to ചന്ത at 6:40 AM."))

    def test_order_is_repaired_not_refused(self):
        result = self.check(
            brief(
                order=[DONE, GALLERY, GALLERY, "20000000-0000-4000-8000-0000000000ff"]
            )
        )
        self.assertEqual([str(i) for i in result.order], [FERRY, GALLERY])

    def test_the_next_mission_moves_to_the_front(self):
        result = self.check(brief(order=[GALLERY, FERRY]))
        self.assertEqual([str(i) for i in result.order], [FERRY, GALLERY])


class SharedChecksTest(SimpleTestCase):
    """The rows that both kinds share, checked for each."""

    def test_shape_for_both(self):
        for check, data in (
            (check_command, {"commands": []}),
            (check_brief, {"headline": "x"}),
        ):
            with self.subTest(check.__name__):
                spec = SnapshotSpec.model_validate(snapshot())
                with self.assertRaises(Refused):
                    if check is check_brief:
                        check(data, spec)
                    else:
                        check(data, spec, "request")
