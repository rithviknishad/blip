"""
Asks the text provider, checks the answer, and asks once more when it is refused.
"""

import json
import logging
from time import monotonic

from django.utils import timezone

from blip.ai.checks import Refused
from blip.ai.providers import get_text_provider
from blip.ai.providers.base import Message
from blip.ai.providers.errors import UnusableAnswerError
from blip.ai.usage import check_limit, record_usage
from blip.utils.exceptions import ProviderUnavailableError

logger = logging.getLogger(__name__)
TRIES = 2  # The first answer, and one more with the reason for the refusal.


def ask(user, kind, system, message, schema, check, think):
    """
    `check` takes the answer and returns the checked spec, or raises `Refused`. Logs only
    the kind, the reason and the seconds: never the message, the answer or a title.
    """
    check_limit(user)
    provider = get_text_provider()
    messages = [Message("user", message)]
    for attempt in range(1, TRIES + 1):
        started_at = timezone.now()
        started = monotonic()
        try:
            result = provider.complete(system, messages, schema, think=think)
        except UnusableAnswerError as error:
            # Billed, so it is counted, and the error goes on to the caller.
            record_usage(user, kind, error.usage, started_at)
            raise
        record_usage(user, kind, result.usage, started_at)
        try:
            checked = check(result.data)
        except Refused as refusal:
            reason = str(refusal)
            logger.info(
                "AI %s answer %d refused after %.1f s: %s",
                kind,
                attempt,
                monotonic() - started,
                reason,
            )
            if attempt == TRIES:
                raise ProviderUnavailableError from None
            messages += [
                Message("assistant", json.dumps(result.data, ensure_ascii=False)),
                Message("user", f"That answer was refused: {reason} Answer again."),
            ]
            continue
        logger.info("AI %s answer ready after %.1f s", kind, monotonic() - started)
        return checked
    raise ProviderUnavailableError
