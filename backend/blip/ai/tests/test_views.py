"""The three routes, end to end through the API, with a scripted provider."""

from decimal import Decimal
from unittest.mock import patch

from django.test import override_settings
from django.urls import reverse

from blip.ai.models import AIUsage
from blip.ai.providers.scripted import ScriptedTextProvider
from blip.ai.tests.fixtures import (
    DONE,
    FERRY,
    answer,
    brief,
    command,
    mission,
    snapshot,
)
from blip.utils.tests.base import BlipAPITestBase


class AIRoutesTest(BlipAPITestBase):
    def post(self, url, provider, body):
        with patch("blip.ai.service.get_text_provider", return_value=provider):
            return self.client.post(url, body, format="json")

    def command_body(self, **changes):
        return {
            "text": "Post the parcel",
            "snapshot": snapshot(),
            "source": "text",
        } | changes

    def test_a_command_is_answered_when_it_passes(self):
        good = answer([command("complete", mission_id=FERRY)], reply="Ferry done.")
        provider = ScriptedTextProvider([good])
        response = self.post(reverse("ai-command"), provider, self.command_body())
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["reply"], "Ferry done.")
        self.assertEqual(response.data["commands"][0]["name"], "complete")
        self.assertEqual(len(provider.calls), 1)
        self.assertTrue(provider.calls[0]["think"])

    def test_a_snapshot_with_a_position_is_refused(self):
        bad = snapshot()
        bad["missions"][0]["latitude"] = 9.9
        response = self.post(
            reverse("ai-command"),
            ScriptedTextProvider([]),
            self.command_body(snapshot=bad),
        )
        self.assert_error(
            response,
            400,
            "validation_error",
            loc=["snapshot", "missions", 0, "latitude"],
        )

    def test_a_date_that_does_not_exist_is_a_400_on_both_routes(self):
        bad = snapshot(now="2026-02-30T06:20")
        provider = ScriptedTextProvider([])
        response = self.post(
            reverse("ai-command"), provider, self.command_body(snapshot=bad)
        )
        self.assert_error(response, 400, "validation_error", loc=["snapshot", "now"])
        response = self.post(reverse("ai-brief"), provider, {"snapshot": bad})
        self.assert_error(response, 400, "validation_error", loc=["snapshot", "now"])
        self.assertEqual(provider.calls, [])

    def test_a_command_gives_503_after_two_refusals(self):
        bad = answer(
            [command("complete", mission_id="20000000-0000-4000-8000-0000000000ff")]
        )
        provider = ScriptedTextProvider([bad, bad])
        response = self.post(reverse("ai-command"), provider, self.command_body())
        self.assert_error(response, 503, "provider_unavailable")

    @override_settings(BLIP_TEXT_PROVIDER="off")
    def test_the_routes_give_503_when_the_text_provider_is_off(self):
        provider = ScriptedTextProvider([])
        response = self.post(reverse("ai-command"), provider, self.command_body())
        self.assert_error(response, 503, "provider_unavailable")
        response = self.post(reverse("ai-brief"), provider, {"snapshot": snapshot()})
        self.assert_error(response, 503, "provider_unavailable")
        self.assertEqual(provider.calls, [])

    def spend_the_limit(self):
        AIUsage.objects.create(
            owner=self.user,
            kind="brief",
            provider="fake",
            model="fake",
            estimated_cost=Decimal(10),
        )

    def test_the_limit_gives_429_on_the_command_route(self):
        self.spend_the_limit()
        provider = ScriptedTextProvider([])
        response = self.post(reverse("ai-command"), provider, self.command_body())
        self.assert_error(response, 429, "spending_limit")
        self.assertEqual(provider.calls, [])

    def test_the_limit_gives_429_on_the_brief_route(self):
        self.spend_the_limit()
        provider = ScriptedTextProvider([])
        response = self.post(reverse("ai-brief"), provider, {"snapshot": snapshot()})
        self.assert_error(response, 429, "spending_limit")
        self.assertEqual(provider.calls, [])

    def test_a_brief_is_answered(self):
        provider = ScriptedTextProvider([brief()])
        response = self.post(reverse("ai-brief"), provider, {"snapshot": snapshot()})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["next_mission_id"], FERRY)
        self.assertFalse(provider.calls[0]["think"])

    def test_a_brief_with_nothing_open_is_refused_before_the_call(self):
        nothing = snapshot(
            missions=[mission(DONE, "Buy tea", "done")],
        )
        provider = ScriptedTextProvider([])
        response = self.post(reverse("ai-brief"), provider, {"snapshot": nothing})
        self.assert_error(response, 400, "validation_error", loc=["snapshot"])
        self.assertEqual(provider.calls, [])

    def test_status_reports_each_service_and_the_spending(self):
        AIUsage.objects.create(
            owner=self.user,
            kind="brief",
            provider="fake",
            model="fake",
            estimated_cost=Decimal("1.5"),
        )
        response = self.client.get(reverse("ai-status"))
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data,
            {
                "text": "ready",
                "stt": "ready",
                "tts": "ready",
                "spent_this_month": 1.5,
                "monthly_limit": 10.0,
            },
        )

    @override_settings(BLIP_STT_PROVIDER="off", BLIP_TTS_PROVIDER="fake")
    def test_status_says_off_and_limit_reached(self):
        AIUsage.objects.create(
            owner=self.user,
            kind="brief",
            provider="fake",
            model="fake",
            estimated_cost=Decimal(10),
        )
        response = self.client.get(reverse("ai-status"))
        self.assertEqual(response.data["text"], "limit_reached")
        self.assertEqual(response.data["stt"], "off")
        self.assertEqual(response.data["tts"], "limit_reached")
