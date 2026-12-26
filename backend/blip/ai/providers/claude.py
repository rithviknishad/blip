"""The Claude adapter. Only this folder may name the vendor."""

import logging
import os
import time
from decimal import Decimal

import anthropic
from django.conf import settings

from blip.ai.providers.base import TextProvider, TextResult
from blip.ai.providers.errors import UnusableAnswerError
from blip.utils.exceptions import ProviderUnavailableError
from blip.utils.providers import Usage

logger = logging.getLogger(__name__)

DEFAULT_MODEL = "claude-haiku-5-5"
PER_MILLION = Decimal(1_000_000)
# Dollars per million tokens.
PRICES = {
    DEFAULT_MODEL: {
        "input": Decimal("0.10"),
        "cache_write": Decimal("0.125"),
        "cache_read": Decimal("0.01"),
        "output": Decimal("0.50"),
    },
}
_warned_models = set()


class ClaudeTextProvider(TextProvider):
    def __init__(self):
        self._client = None

    def client(self):
        if self._client is None:
            self._client = anthropic.Anthropic(
                api_key=os.environ.get("ANTHROPIC_API_KEY", ""),
                timeout=20,
                max_retries=1,
            )
        return self._client

    def complete(self, system, messages, schema, *, think):
        model = settings.BLIP_TEXT_MODEL or DEFAULT_MODEL
        system_text = system
        if think:
            system_text += "\n\nAnswer only by calling the `answer` tool, once."
        request = {
            "model": model,
            "max_tokens": 6000,
            "output_config": {"effort": "low"},
            "system": [
                {
                    "type": "text",
                    "text": system_text,
                    "cache_control": {"type": "ephemeral"},
                }
            ],
            "messages": [{"role": m.role, "content": m.content} for m in messages],
            "tools": [
                {
                    "name": "answer",
                    "description": "Your whole answer.",
                    "input_schema": schema,
                }
            ],
            "tool_choice": (
                {"type": "auto"} if think else {"type": "tool", "name": "answer"}
            ),
        }
        started = time.monotonic()
        try:
            response = self.client().messages.create(**request)
        except anthropic.APIError:
            raise ProviderUnavailableError from None
        seconds = time.monotonic() - started
        usage = self._usage(model, response.usage, seconds)
        block = next((b for b in response.content if b.type == "tool_use"), None)
        if response.stop_reason != "tool_use" or block is None:
            raise UnusableAnswerError(usage)
        return TextResult(data=block.input, usage=usage)

    def _usage(self, model, usage, seconds):
        input_tokens = usage.input_tokens or 0
        cache_write = usage.cache_creation_input_tokens or 0
        cache_read = usage.cache_read_input_tokens or 0
        output_tokens = usage.output_tokens or 0
        prices = PRICES.get(model)
        if prices is None:
            if model not in _warned_models:
                _warned_models.add(model)
                logger.warning("No price is known for model %s; it costs 0.", model)
            cost = Decimal(0)
        else:
            cost = (
                input_tokens * prices["input"]
                + cache_write * prices["cache_write"]
                + cache_read * prices["cache_read"]
                + output_tokens * prices["output"]
            ) / PER_MILLION
        return Usage(
            provider="claude",
            model=model,
            input_units=input_tokens + cache_write + cache_read,
            output_units=output_tokens,
            seconds=seconds,
            cost=cost,
        )
