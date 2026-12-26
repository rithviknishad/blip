"""The Claude adapter with the vendor's client patched. No network."""

import logging
import os
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import Mock, patch

import anthropic
from django.test import SimpleTestCase, override_settings

from blip.ai.providers import claude
from blip.ai.providers.base import Message
from blip.ai.providers.claude import ClaudeTextProvider
from blip.ai.providers.errors import UnusableAnswerError
from blip.utils.exceptions import ProviderUnavailableError

SCHEMA = {"type": "object", "properties": {"reply": {"type": "string"}}}
ANSWER = {"reply": "Done."}


def response(stop_reason="tool_use", blocks=None, usage=None):
    if blocks is None:
        blocks = [SimpleNamespace(type="tool_use", input=ANSWER)]
    return SimpleNamespace(
        stop_reason=stop_reason,
        content=blocks,
        usage=usage
        or SimpleNamespace(
            input_tokens=1000,
            cache_creation_input_tokens=2000,
            cache_read_input_tokens=4000,
            output_tokens=500,
        ),
    )


class ClaudeTextProviderTest(SimpleTestCase):
    def setUp(self):
        claude._warned_models.clear()  # noqa: SLF001
        self.patcher = patch("anthropic.Anthropic")
        self.client_class = self.patcher.start()
        self.addCleanup(self.patcher.stop)
        self.create = self.client_class.return_value.messages.create
        self.create.return_value = response()

    def complete(self, think):
        return ClaudeTextProvider().complete(
            "Be brief.", [Message("user", "What now?")], SCHEMA, think=think
        )

    def test_think_lets_the_model_choose_the_tool(self):
        result = self.complete(think=True)
        kwargs = self.create.call_args.kwargs
        self.assertEqual(kwargs["tool_choice"], {"type": "auto"})
        self.assertIn(
            "Answer only by calling the `answer` tool, once.",
            kwargs["system"][0]["text"],
        )
        self.assertEqual(result.data, ANSWER)

    def test_without_think_the_answer_tool_is_forced(self):
        self.complete(think=False)
        kwargs = self.create.call_args.kwargs
        self.assertEqual(kwargs["tool_choice"], {"type": "tool", "name": "answer"})
        self.assertNotIn("once.", kwargs["system"][0]["text"])

    def test_the_request_has_the_settings_we_chose(self):
        self.complete(think=True)
        kwargs = self.create.call_args.kwargs
        self.assertEqual(kwargs["model"], "claude-haiku-5-5")
        self.assertEqual(kwargs["max_tokens"], 6000)
        self.assertEqual(kwargs["output_config"], {"effort": "low"})
        self.assertEqual(kwargs["system"][0]["cache_control"], {"type": "ephemeral"})
        self.assertEqual(kwargs["tools"][0]["input_schema"], SCHEMA)
        self.assertNotIn("format", kwargs["output_config"])
        self.assertNotIn("strict", kwargs["tools"][0])

    def test_the_client_is_made_with_the_key_and_limits(self):
        with patch.dict(os.environ, {"ANTHROPIC_API_KEY": "test-key"}):
            self.complete(think=True)
        self.client_class.assert_called_once_with(
            api_key="test-key", timeout=20, max_retries=1
        )

    def test_cost_and_units(self):
        usage = self.complete(think=True).usage
        self.assertEqual(usage.cost, Decimal("0.00064"))
        self.assertEqual((usage.input_units, usage.output_units), (7000, 500))
        self.assertEqual((usage.provider, usage.model), ("claude", "claude-haiku-5-5"))

    @override_settings(BLIP_TEXT_MODEL="another-model")
    def test_an_unknown_model_costs_nothing_and_is_logged_once(self):
        with self.assertLogs("blip.ai.providers.claude", level=logging.WARNING) as logs:
            first = self.complete(think=True).usage
            second = self.complete(think=True).usage
        self.assertEqual((first.cost, second.cost), (Decimal(0), Decimal(0)))
        self.assertEqual(len(logs.records), 1)

    def test_an_api_error_gives_provider_unavailable_without_usage(self):
        self.create.side_effect = anthropic.APIConnectionError(request=Mock())
        with self.assertRaises(ProviderUnavailableError) as raised:
            self.complete(think=True)
        self.assertNotIsInstance(raised.exception, UnusableAnswerError)

    def test_a_stop_other_than_tool_use_is_billed_and_unusable(self):
        self.create.return_value = response(stop_reason="max_tokens")
        with self.assertRaises(UnusableAnswerError) as raised:
            self.complete(think=True)
        self.assertEqual(raised.exception.usage.cost, Decimal("0.00064"))
        self.assertEqual(raised.exception.usage.input_units, 7000)

    def test_no_tool_block_is_billed_and_unusable(self):
        self.create.return_value = response(
            blocks=[SimpleNamespace(type="text", text="hi")]
        )
        with self.assertRaises(UnusableAnswerError) as raised:
            self.complete(think=True)
        self.assertEqual(raised.exception.usage.output_units, 500)
