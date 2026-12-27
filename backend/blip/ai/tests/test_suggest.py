"""Side missions: what the AI may offer, and what is refused. Everything is invented."""

import json
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings
from django.urls import reverse

from blip.ai.checks import Refused, check_suggest
from blip.ai.models import AIUsage
from blip.ai.providers.scripted import ScriptedTextProvider
from blip.ai.spec import AISuggestRequestSpec
from blip.ai.tests.fixtures import snapshot
from blip.users.tests.test_access_token import AccessTokenTestBase
from blip.utils.tests.base import BlipAPITestBase
from blip.world.models import Mission, Place

PARK = {
    "ref": "c1",
    "name": "Tamarind Park",
    "category": "outdoors",
    "distance": "about 700 m",
    "open_until": None,
}
CAFE = {
    "ref": "c2",
    "name": "Café No. 17",
    "category": "food",
    "distance": "about 300 m",
    "open_until": "2026-12-28T18:00",
}
LOCAL_NAME = {**PARK, "ref": "c3", "name": "കടൽ പാർക്ക്"}


def body(**changes):
    return {
        "snapshot": snapshot(),
        "free_minutes": 60,
        "candidates": [PARK, CAFE, LOCAL_NAME],
    } | changes


def offer(ref="c1", title="Walk through Tamarind Park", reason="Some green, close by."):
    return {"ref": ref, "title": title, "reason": reason}


def answer(*offers):
    return {"suggestions": list(offers)}


class SuggestChecksTest(SimpleTestCase):
    def check(self, *offers):
        request = AISuggestRequestSpec.model_validate(body())
        return check_suggest(answer(*offers), request)

    def assert_refused(self, *offers):
        with self.assertRaises(Refused):
            self.check(*offers)

    def test_good_offers_pass_and_so_does_none(self):
        coffee = offer("c2", "Have a coffee at Café No. 17", "Open until 6 PM.")
        self.assertEqual(
            [offer.ref for offer in self.check(coffee, offer()).suggestions],
            ["c2", "c1"],
        )
        self.assertEqual(self.check().suggestions, [])

    def test_a_place_that_is_no_candidate_is_refused(self):
        self.assert_refused(offer("c4"))
        self.assert_refused(offer(), offer("c9", "See the Moon Palace", "Close by."))

    def test_the_same_place_twice_is_refused(self):
        self.assert_refused(offer(), offer())

    def test_more_than_three_are_refused(self):
        offers = [offer(f"c{number}") for number in range(1, 5)]
        self.assert_refused(*offers)

    def test_a_title_has_to_name_its_own_candidate(self):
        for title in (
            "Walk through Moon Park",
            "Have a coffee at Café No. 17",  # another candidate
            "Take a walk",
            "Walk through Tamarind Parkway",
        ):
            with self.subTest(title):
                self.assert_refused(offer(title=title))
        self.check(offer(title="Walk through the tamarind park"))
        self.check(offer("c2", "Have a coffee at Cafe No 17"))

    def test_a_name_in_another_script_stays_and_other_words_do_not(self):
        self.check(offer("c3", "Walk through കടൽ പാർക്ക്"))
        self.assert_refused(offer("c3", "Walk through കടൽ പാർക്ക്", "നല്ല സ്ഥലം"))

    def test_a_clock_time_has_to_be_in_the_request(self):
        coffee = "Have a coffee at Café No. 17"
        self.check(offer("c2", coffee, "Open until 18:00."))
        self.assert_refused(offer("c2", coffee, "Open until 9 PM."))
        # The closing time of another place.
        self.assert_refused(offer(reason="Open until 6 PM."))

    def test_any_other_number_has_to_be_in_the_request(self):
        self.check(offer(reason="About 700 m, and 60 minutes are enough."))
        self.assert_refused(offer(reason="Rated 5 stars."))
        self.assert_refused(offer(reason="It is about 200 m away."))

    def test_no_day_is_named(self):
        self.assert_refused(offer(reason="Good for a Monday."))
        self.assert_refused(offer(reason="It is gone tomorrow."))

    def test_what_a_place_is_like_is_made_up_unless_it_is_its_name(self):
        for reason in ("A quiet cup.", "Famous for its view.", "The best coffee."):
            with self.subTest(reason):
                self.assert_refused(offer(reason=reason))
        cove = {**PARK, "name": "Quiet Cove"}
        request = AISuggestRequestSpec.model_validate(body(candidates=[cove]))
        check_suggest(answer(offer(title="Walk to Quiet Cove")), request)

    def test_a_reason_is_at_most_110_characters(self):
        self.check(offer(reason="x" * 110))
        self.assert_refused(offer(reason="x" * 111))


class SuggestRouteTest(BlipAPITestBase):
    def post(self, provider, data=None):
        with patch("blip.ai.service.get_text_provider", return_value=provider):
            return self.client.post(
                reverse("ai-suggest"), data or body(), format="json"
            )

    def test_offers_are_answered_and_nothing_is_saved(self):
        response = self.post(ScriptedTextProvider([answer(offer())]))
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data, answer(offer()))
        self.assertFalse(Mission.objects.exists() or Place.objects.exists())
        self.assertEqual(AIUsage.objects.get().kind, "suggest")

    def test_the_ai_gets_the_minutes_and_the_candidates(self):
        provider = ScriptedTextProvider([answer()])
        self.post(provider)
        message = provider.calls[0]["messages"][0].content
        self.assertIn("<free_minutes>\n60\n</free_minutes>", message)
        self.assertIn('"name":"Tamarind Park"', message)
        self.assertFalse(provider.calls[0]["think"])

    def test_a_lie_is_asked_about_once_more(self):
        provider = ScriptedTextProvider([answer(offer("c9")), answer(offer())])
        self.assertEqual(self.post(provider).data, answer(offer()))
        self.assertIn("Use only refs", provider.calls[1]["messages"][-1].content)

    def test_two_lies_give_503(self):
        provider = ScriptedTextProvider([answer(offer("c9")), answer(offer("c9"))])
        self.assert_error(self.post(provider), 503, "provider_unavailable")

    def test_the_log_holds_no_name(self):
        provider = ScriptedTextProvider([answer(offer("c9")), answer(offer())])
        with self.assertLogs("blip.ai.service", "INFO") as logs:
            self.post(provider)
        text = "\n".join(logs.output)
        for word in ("Tamarind", "c9", "700", "Kolkata"):
            self.assertNotIn(word, text)

    def test_what_would_say_where_somebody_is_is_refused(self):
        for change in (
            {"ref": "node/2001"},
            {"distance": "712 m"},
            {"distance": "about 712.4 m"},
            {"latitude": 9.98},
        ):
            with self.subTest(change):
                provider = ScriptedTextProvider([])
                data = body(candidates=[{**PARK, **change}])
                self.assertEqual(self.post(provider, data).status_code, 400)
                self.assertEqual(provider.calls, [])

    def test_a_request_that_makes_no_sense_is_refused_before_the_call(self):
        for changes, loc in (
            ({"candidates": []}, ["candidates"]),
            ({"candidates": [PARK, PARK]}, ["candidates"]),
            ({"candidates": [{**PARK, "ref": f"c{n}"} for n in range(21)]}, None),
            ({"free_minutes": 0}, ["free_minutes"]),
            (
                {"candidates": [{**CAFE, "open_until": "2026-02-30T18:00"}]},
                ["candidates", 0, "open_until"],
            ),
        ):
            with self.subTest(json.dumps(changes)[:60]):
                provider = ScriptedTextProvider([])
                response = self.post(provider, body(**changes))
                self.assertEqual(response.status_code, 400, response.data)
                if loc:
                    self.assertEqual(response.data["errors"][0]["loc"], loc)
                self.assertEqual(provider.calls, [])

    def asked_about(self, candidates, **changes):
        """The refs that reach the AI."""
        provider = ScriptedTextProvider([answer()])
        response = self.post(provider, body(candidates=candidates, **changes))
        self.assertEqual(response.data, answer())
        if not provider.calls:
            return []
        message = provider.calls[0]["messages"][0].content
        return [c["ref"] for c in candidates if f'"ref":"{c["ref"]}"' in message]

    def test_what_is_too_far_never_reaches_the_ai(self):
        ways = {"c1": "about 900 m", "c2": "about 1 km", "c3": "about 2 km", "c4": None}
        candidates = [
            {**PARK, "ref": ref, "distance": way} for ref, way in ways.items()
        ]
        self.assertEqual(self.asked_about(candidates), ["c1", "c2", "c4"])
        self.assertEqual(self.asked_about(candidates, free_minutes=30), ["c4"])
        self.assertEqual(self.asked_about(candidates, free_minutes=120), [*ways])

    def test_what_closes_too_soon_never_reaches_the_ai(self):
        # It is 6:20, and 300 m are about four minutes. Then twenty minutes to stay.
        ends = {"c1": "06:44", "c2": "06:45", "c3": "06:10"}
        candidates = [
            {**CAFE, "ref": ref, "open_until": f"2026-12-28T{end}"}
            for ref, end in ends.items()
        ]
        self.assertEqual(self.asked_about(candidates), ["c2"])

    def test_a_place_that_an_open_mission_leads_to_never_reaches_the_ai(self):
        jetty = {**PARK, "name": "Harbour ferry jetty"}
        self.assertEqual(self.asked_about([jetty, CAFE]), ["c2"])

    def test_nothing_is_paid_when_nothing_can_fit(self):
        self.assertEqual(self.asked_about([{**PARK, "distance": "about 9 km"}]), [])
        self.assertFalse(AIUsage.objects.exists())

    @override_settings(BLIP_TEXT_PROVIDER="off")
    def test_off_gives_503(self):
        provider = ScriptedTextProvider([])
        self.assert_error(self.post(provider), 503, "provider_unavailable")
        self.assertEqual(provider.calls, [])


class SuggestForAgentsTest(AccessTokenTestBase):
    def test_the_route_is_closed_to_a_key(self):
        key = self.make()["token"]
        response = self.ask(key, "post", reverse("ai-suggest"), body())
        self.assertEqual(response.status_code, 403)
