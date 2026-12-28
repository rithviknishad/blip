"""The ElevenLabs adapters. Only this folder may name the vendor."""

import logging
import os
from datetime import timedelta
from decimal import Decimal

import requests
from django.conf import settings
from django.utils import timezone

from blip.utils.exceptions import ProviderUnavailableError
from blip.utils.providers import Usage
from blip.voice.providers.base import (
    Speech,
    SpeechToTextProvider,
    SttSession,
    TextToSpeechProvider,
)

logger = logging.getLogger(__name__)
# Keeps its connection open. Getting a session opens it, so every reply of a conversation
# starts about 0.1 s sooner (docs/evidence/phase-2/2a.md).
http = requests.Session()

API = "https://api.elevenlabs.io/v1"
TIMEOUT_SECONDS = 10
CHUNK = 4096

LISTENING_MODEL = "scribe_v3_live"
TOKEN_LIFETIME = timedelta(minutes=15)
# The vendor closes a session after this time, so this is the most it can cost. Every
# press of the microphone is a session (ADR 0030), so it is not longer than one needs:
# about 200 words.
MAX_SECONDS = 90

# The quickest one: a whole reply after 0.3 s. It speaks no Malayalam, and Blip answers in
# English only (ADR 0018).
SPEAKING_MODEL = "eleven_flash_v2_5"
SPEAKING_FORMAT = "mp3_44100_64"
# "River", calm and neutral. One of the voices that every account can use, also with a key
# that may not list them.
DEFAULT_VOICE = "SAz9YHcvj6GT2YYXdXww"

# Dollars. Listening includes what the vendor adds for `keyterms`.
PRICE_PER_HOUR = Decimal("0.27")
PRICE_PER_CHARACTER = Decimal("0.04") / 1000


def post(path, **kwargs):
    """
    Logs the status or the kind of failure, and nothing else: the error of a bad header
    holds the key itself.
    """
    headers = {"xi-api-key": os.environ.get("ELEVENLABS_API_KEY", "")}
    try:
        response = http.post(
            f"{API}/{path}",
            headers=headers,
            timeout=TIMEOUT_SECONDS,
            allow_redirects=False,  # or the key would go along
            **kwargs,
        )
    except requests.RequestException as error:
        logger.warning("The voice service failed: %s", type(error).__name__)
        raise ProviderUnavailableError from None
    if response.status_code != requests.codes.ok:
        logger.warning("The voice service answered %d", response.status_code)
        response.close()
        raise ProviderUnavailableError
    return response


class ElevenLabsSpeechToTextProvider(SpeechToTextProvider):
    def create_session(self, words):
        language, *others = settings.BLIP_SPEECH_LANGUAGES
        expires_at = timezone.now() + TOKEN_LIFETIME
        response = post(
            "single-use-token/realtime_scribe",
            params={"max_session_duration_seconds": MAX_SECONDS},
        )
        try:
            token = response.json()["token"]
        except (ValueError, KeyError, TypeError):
            logger.warning("The voice service gave no token")
            raise ProviderUnavailableError from None
        return SttSession(
            token=token,
            expires_at=expires_at,
            max_seconds=MAX_SECONDS,
            options={
                "model_id": LISTENING_MODEL,
                "audio_format": "pcm_16000",
                # The app says when I have finished, never the service. It refuses the
                # options of the other strategies with this one.
                "commit_strategy": "manual",
                "multilang_mode": bool(others),
                "language_code": language,
                "secondary_languages": others,
                "no_verbatim": True,
                "keyterms": words,
            },
            # The server does not see how long the session lasts, so it counts the most.
            usage=Usage(
                provider="elevenlabs",
                model=LISTENING_MODEL,
                input_units=MAX_SECONDS,
                seconds=MAX_SECONDS,
                cost=PRICE_PER_HOUR * MAX_SECONDS / 3600,
            ),
        )


class ElevenLabsTextToSpeechProvider(TextToSpeechProvider):
    def speak(self, text):
        voice = settings.BLIP_VOICE or DEFAULT_VOICE
        response = post(
            f"text-to-speech/{voice}/stream",
            params={"output_format": SPEAKING_FORMAT},
            json={"text": text, "model_id": SPEAKING_MODEL},
            stream=True,
        )
        chunks = response.iter_content(CHUNK)
        # Wait for the first sound: until then, a failure can still be a 503.
        try:
            first = next(chunks)
        except (requests.RequestException, StopIteration) as error:
            logger.warning("The voice service gave no sound: %s", type(error).__name__)
            response.close()
            raise ProviderUnavailableError from None
        return Speech(
            audio=rest_of(response, first, chunks),
            content_type="audio/mpeg",
            usage=Usage(
                provider="elevenlabs",
                model=SPEAKING_MODEL,
                input_units=len(text),
                cost=PRICE_PER_CHARACTER * len(text),
            ),
        )


def rest_of(response, first, chunks):
    """
    Closes the connection at the end, and when the listener leaves early. If it breaks,
    the sound just ends: the answer has started, so its status cannot change.
    """
    with response:
        yield first
        try:
            yield from chunks
        except requests.RequestException as error:
            logger.warning("The voice broke off: %s", type(error).__name__)
