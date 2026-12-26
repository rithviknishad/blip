"""The asking, the second try, the limit and the logs. The provider is scripted."""

from datetime import datetime
from decimal import Decimal
from unittest.mock import patch
from zoneinfo import ZoneInfo

from blip.ai.checks import check_command
from blip.ai.models import AIUsage
from blip.ai.providers.scripted import ScriptedTextProvider
from blip.ai.schemas import COMMAND_SCHEMA
from blip.ai.service import ask
from blip.ai.spec import SnapshotSpec
from blip.ai.tests.fixtures import FERRY, answer, command, snapshot
from blip.ai.usage import spent_this_month
from blip.utils.exceptions import ProviderUnavailableError, SpendingLimitError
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

    def test_logs_hold_no_title_or_text(self):
        provider = ScriptedTextProvider([self.bad(), self.good()])
        with self.assertLogs("blip.ai.service", level="INFO") as logs:
            self.ask(provider)
        self.assertNotIn(SECRET_TITLE, "\n".join(logs.output))
        self.assertTrue(any("refused" in line for line in logs.output))
