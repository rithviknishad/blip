import io
import wave
from datetime import timedelta

from django.utils import timezone

from blip.utils.providers import Usage
from blip.voice.providers.base import (
    Speech,
    SpeechToTextProvider,
    SttSession,
    TextToSpeechProvider,
)

SAMPLE_RATE = 8000
SECONDS_PER_CHARACTER = 0.05
CHUNK = 4096


class FakeSpeechToTextProvider(SpeechToTextProvider):
    def create_session(self, words):
        max_seconds = 180
        return SttSession(
            token="fake-token",
            expires_at=timezone.now() + timedelta(seconds=max_seconds),
            max_seconds=max_seconds,
            options={},
            usage=Usage(provider="fake", model="fake-stt"),
        )


class FakeTextToSpeechProvider(TextToSpeechProvider):
    """Silence, about as long as the sentence would take to say."""

    def speak(self, text):
        frames = int(len(text) * SECONDS_PER_CHARACTER * SAMPLE_RATE)
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as audio:
            audio.setnchannels(1)
            audio.setsampwidth(1)
            audio.setframerate(SAMPLE_RATE)
            audio.writeframes(b"\x80" * frames)
        data = buffer.getvalue()
        return Speech(
            audio=(data[i : i + CHUNK] for i in range(0, len(data), CHUNK)),
            content_type="audio/wav",
            usage=Usage(
                provider="fake",
                model="fake-tts",
                input_units=len(text),
                seconds=frames / SAMPLE_RATE,
            ),
        )
