"""The ElevenLabs adapters. Only this folder may name the vendor."""

import logging
import os
from datetime import timedelta
from decimal import Decimal

import requests
from django.conf import settings
from django.core.cache import cache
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
# The vendor closes a session after this time, so this is the most it can cost.
MAX_SECONDS = 180

# The quickest one: a whole reply after 0.3 s. It speaks no Malayalam, and Blip answers in
# English only (ADR 0018).
SPEAKING_MODEL = "eleven_flash_v2_5"
SPEAKING_FORMAT = "mp3_44100_64"
VOICE_KEY = "voice:elevenlabs:first"
VOICE_SECONDS = 24 * 60 * 60

# Dollars. Listening includes what the vendor adds for `keyterms`.
PRICE_PER_HOUR = Decimal("0.27")
PRICE_PER_CHARACTER = Decimal("0.04") / 1000


def send(method, path, **kwargs):
    """
    Logs the status or the kind of failure, and nothing else: the error of a bad header
    holds the key itself.
    """
    headers = {"xi-api-key": os.environ.get("ELEVENLABS_API_KEY", "")}
    try:
        response = http.request(
            method,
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
        response = send(
            "POST",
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
                "commit_strategy": "turn_prediction",
                # 700 is no safer: at 400 no recorded sentence was cut, and it is 0.2 s
                # quicker.
                "end_of_turn_silence_ms": 400,
                "vad_silence_threshold_secs": 1.2,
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


def first_voice():
    """Without a setting, the account's own first voice. Every account has some."""
    voice = cache.get(VOICE_KEY)
    if voice is None:
        try:
            voice = send("GET", "voices").json()["voices"][0]["voice_id"]
        except (ValueError, KeyError, IndexError, TypeError):
            logger.warning("The voice service listed no voice")
            raise ProviderUnavailableError from None
        cache.set(VOICE_KEY, voice, timeout=VOICE_SECONDS)
    return voice


class ElevenLabsTextToSpeechProvider(TextToSpeechProvider):
    def speak(self, text):
        voice = settings.BLIP_VOICE or first_voice()
        response = send(
            "POST",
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
