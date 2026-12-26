"""The asking, the second try, the limit and the logs. The provider is scripted."""

from datetime import datetime
from decimal import Decimal
from unittest.mock import patch
from zoneinfo import ZoneInfo

from blip.ai.checks import check_command
from blip.ai.models import AIUsage
from blip.ai.providers.errors import UnusableAnswerError
from blip.ai.providers.scripted import ScriptedTextProvider
from blip.ai.schemas import COMMAND_SCHEMA
from blip.ai.service import ask
from blip.ai.spec import SnapshotSpec
from blip.ai.tests.fixtures import FERRY, PLACE, answer, command, mission, snapshot
from blip.ai.usage import spent_this_month
from blip.utils.exceptions import ProviderUnavailableError, SpendingLimitError
from blip.utils.providers import Usage
from blip.utils.tests.base import BlipAPITestBase

SECRET_TITLE = "Secret harbour errand"


class ServiceTest(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        self.spec = SnapshotSpec.model_validate(snapshot())

    def ask(self, provider):
        def check(data):
            return check_command(data, self.spec, SECRET_TITLE)

        with patch("blip.ai.service.get_text_provider", return_value=provider):
            return ask(
                self.user,
                "command",
                "Be brief.",
                f"<request>\n{SECRET_TITLE}\n</request>",
                COMMAND_SCHEMA,
                check,
                think=True,
            )

    def bad(self):
        return answer(
            [command("complete", mission_id="20000000-0000-4000-8000-0000000000ff")]
        )

    def good(self):
        return answer([command("complete", mission_id=FERRY)], reply="Ferry done.")

    def test_a_refused_answer_is_asked_again_with_the_reason(self):
        provider = ScriptedTextProvider([self.bad(), self.good()])
        result = self.ask(provider)
        self.assertEqual(result.reply, "Ferry done.")
        second = provider.calls[1]["messages"]
        self.assertEqual([m.role for m in second], ["user", "assistant", "user"])
        self.assertIn(
            "That answer was refused: An ID is not in the snapshot", second[2].content
        )
        self.assertTrue(second[2].content.endswith("Answer again."))

    def test_both_calls_are_recorded(self):
        provider = ScriptedTextProvider([self.bad(), self.good()], cost=Decimal("0.01"))
        self.ask(provider)
        usage = AIUsage.objects.filter(owner=self.user)
        self.assertEqual(usage.count(), 2)
        self.assertEqual(usage.first().kind, "command")
        self.assertEqual(spent_this_month(self.user), Decimal("0.02"))

    def test_two_refusals_give_provider_unavailable(self):
        provider = ScriptedTextProvider([self.bad(), self.bad()], cost=Decimal("0.01"))
        with self.assertRaises(ProviderUnavailableError):
            self.ask(provider)
        self.assertEqual(AIUsage.objects.filter(owner=self.user).count(), 2)
        self.assertEqual(len(provider.calls), 2)

    def test_the_limit_stops_the_call_before_it_is_made(self):
        AIUsage.objects.create(
            owner=self.user,
            kind="command",
            provider="scripted",
            model="scripted",
            estimated_cost=Decimal(10),
        )
        provider = ScriptedTextProvider([self.good()])
        with self.assertRaises(SpendingLimitError):
            self.ask(provider)
        self.assertEqual(provider.calls, [])

    def test_a_new_month_starts_at_midnight_in_the_users_timezone(self):
        self.user.timezone = "Asia/Kolkata"
        self.user.save()
        # 18:00 UTC on 31 December is 23:30 in Kolkata: December for both.
        # 19:00 UTC is 00:30 on 1 January in Kolkata, but still December in UTC.
        for started_at, cost in (
            (datetime(2026, 12, 31, 18, 0, tzinfo=ZoneInfo("UTC")), Decimal(3)),
            (datetime(2026, 12, 31, 19, 0, tzinfo=ZoneInfo("UTC")), Decimal(5)),
        ):
            AIUsage.objects.create(
                owner=self.user,
                kind="brief",
                provider="scripted",
                model="scripted",
                started_at=started_at,
                estimated_cost=cost,
            )
        now = datetime(2027, 1, 1, 1, 0, tzinfo=ZoneInfo("Asia/Kolkata"))
        with patch("blip.ai.usage.timezone.now", return_value=now):
            self.assertEqual(spent_this_month(self.user), Decimal(5))
            self.user.timezone = "UTC"
            self.assertEqual(spent_this_month(self.user), Decimal(8))

    def test_a_billed_unusable_answer_is_recorded_and_the_error_goes_on(self):
        usage = Usage(
            provider="other",
            model="m",
            input_units=7,
            output_units=2,
            cost=Decimal("0.02"),
        )
        provider = ScriptedTextProvider([UnusableAnswerError(usage)])
        with self.assertRaises(ProviderUnavailableError):
            self.ask(provider)
        row = AIUsage.objects.get(owner=self.user)
        self.assertEqual((row.input_units, row.estimated_cost), (7, Decimal("0.02")))

    def test_an_error_without_a_response_records_nothing(self):
        provider = ScriptedTextProvider([ProviderUnavailableError()])
        with self.assertRaises(ProviderUnavailableError):
            self.ask(provider)
        self.assertFalse(AIUsage.objects.filter(owner=self.user).exists())

    def test_logs_hold_no_title_text_place_alias_or_answer(self):
        """Each private word is in a place where it could be logged. None may appear."""
        private = ["Zorbelle", "Quillon", "Vesperlane", "Marmalade", "Thistledown"]
        mission_snapshot = snapshot(
            missions=[
                mission(
                    FERRY,
                    f"Collect {private[0]}",
                    "upcoming",
                    "2026-12-28T06:40",
                    "2026-12-28T07:10",
                )
            ],
            places=[
                {
                    "id": PLACE,
                    "name": f"{private[1]} Pier",
                    "aliases": [private[2]],
                    "category": "transport",
                    "distance": "about 2 km",
                }
            ],
        )
        spec = SnapshotSpec.model_validate(mission_snapshot)
        refused = answer(
            [command("complete", mission_id="20000000-0000-4000-8000-0000000000ff")],
            reply=f"Done {private[3]}",
        )
        good = answer(
            [command("complete", mission_id=FERRY)], reply=f"Done {private[4]}"
        )
        provider = ScriptedTextProvider([refused, good])

        def check(data):
            return check_command(data, spec, private[0])

        with (
            patch("blip.ai.service.get_text_provider", return_value=provider),
            self.assertLogs(level="DEBUG") as logs,
        ):
            ask(
                self.user,
                "command",
                "Be brief.",
                f"<request>\n{' '.join(private)}\n</request>",
                COMMAND_SCHEMA,
                check,
                think=True,
            )
        text = "\n".join(logs.output)
        for word in private:
            self.assertNotIn(word, text)
        self.assertTrue(any("refused" in line for line in logs.output))
