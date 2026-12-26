"""The ElevenLabs adapters, through the routes, with `requests` patched. No network."""

import os
from datetime import timedelta
from decimal import Decimal
from unittest.mock import Mock, patch

import requests
from django.core.cache import cache
from django.db import transaction
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone

from blip.ai.models import AIUsage
from blip.utils.tests.base import BlipAPITestBase
from blip.voice.providers.elevenlabs import ElevenLabsTextToSpeechProvider

KEY = "test-key-that-nobody-may-see"
TEXT = "Ferry at 6:40 AM, then the stall unlocks."


def answer(status=200, body=None, chunks=()):
    response = requests.Response()
    response.status_code = status
    response.json = Mock(return_value=body)
    response.iter_content = Mock(side_effect=lambda size: iter(chunks))
    response.close = Mock()
    return response


def breaks_after(*chunks):
    yield from chunks
    raise requests.exceptions.ChunkedEncodingError(KEY)


@override_settings(
    BLIP_STT_PROVIDER="elevenlabs",
    BLIP_TTS_PROVIDER="elevenlabs",
    BLIP_VOICE="voice-1",
)
class ElevenLabsTest(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        self.sent = self.enterContext(patch("requests.Session.request"))
        cache.clear()
        self.enterContext(patch.dict(os.environ, {"ELEVENLABS_API_KEY": KEY}))

    def listen(self, *results):
        return self.post("voice-session", results or [answer(body={"token": "once"})])

    def speak(self, *results):
        return self.post("voice-speak", results or [answer(chunks=[b"one", b"two"])])

    def post(self, name, results):
        self.sent.side_effect = results
        body = {"text": TEXT} if name == "voice-speak" else None
        # An error marks its transaction. Each request gets its own, as in production.
        with transaction.atomic():
            return self.client.post(reverse(name), body, format="json")

    def test_the_request_for_a_listening_token(self):
        self.listen()
        self.sent.assert_called_once_with(
            "POST",
            "https://api.elevenlabs.io/v1/single-use-token/realtime_scribe",
            headers={"xi-api-key": KEY},
            timeout=10,
            allow_redirects=False,
            params={"max_session_duration_seconds": 180},
        )

    def test_a_listening_session(self):
        self.create_place(name="Spice market", aliases=["stall"])
        before = timezone.now()
        response = self.listen()
        self.assertEqual(response.status_code, 200, response.data)
        expires_at = timezone.datetime.fromisoformat(response.data.pop("expires_at"))
        lifetime = timedelta(minutes=15)
        self.assertTrue(before + lifetime <= expires_at <= timezone.now() + lifetime)
        self.assertEqual(
            response.data,
            {
                "provider": "elevenlabs",
                "token": "once",
                "max_seconds": 180,
                "options": {
                    "model_id": "scribe_v3_live",
                    "audio_format": "pcm_16000",
                    "commit_strategy": "turn_prediction",
                    "end_of_turn_silence_ms": 400,
                    "vad_silence_threshold_secs": 1.2,
                    "multilang_mode": True,
                    "language_code": "en",
                    "secondary_languages": ["ml"],
                    "no_verbatim": True,
                    "keyterms": ["Spice market", "stall"],
                },
            },
        )

    def test_a_session_costs_the_most_that_it_can(self):
        self.listen()
        usage = AIUsage.objects.get(owner=self.user)
        self.assertEqual((usage.kind, usage.model), ("stt", "scribe_v3_live"))
        self.assertEqual(usage.input_units, 180)
        self.assertEqual(usage.estimated_cost, Decimal("0.0135"))  # 3 minutes

    @override_settings(BLIP_SPEECH_LANGUAGES=["ml", "en", "ta"])
    def test_the_languages_come_from_the_settings(self):
        options = self.listen().data["options"]
        self.assertEqual(options["language_code"], "ml")
        self.assertEqual(options["secondary_languages"], ["en", "ta"])

    @override_settings(BLIP_SPEECH_LANGUAGES=["en"])
    def test_one_language_does_not_switch(self):
        options = self.listen().data["options"]
        self.assertEqual(options["secondary_languages"], [])
        self.assertFalse(options["multilang_mode"])

    def test_the_request_for_speech(self):
        self.speak()
        self.sent.assert_called_once_with(
            "POST",
            "https://api.elevenlabs.io/v1/text-to-speech/voice-1/stream",
            headers={"xi-api-key": KEY},
            timeout=10,
            allow_redirects=False,
            params={"output_format": "mp3_44100_64"},
            json={"text": TEXT, "model_id": "eleven_flash_v2_5"},
            stream=True,
        )

    def test_speech(self):
        provider_answer = answer(chunks=[b"one", b"two"])
        response = self.speak(provider_answer)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "audio/mpeg")
        self.assertEqual(b"".join(response.streaming_content), b"onetwo")
        provider_answer.close.assert_called_once_with()
        usage = AIUsage.objects.get(owner=self.user)
        self.assertEqual((usage.kind, usage.model), ("tts", "eleven_flash_v2_5"))
        self.assertEqual(usage.input_units, len(TEXT))
        self.assertEqual(usage.estimated_cost, Decimal("0.00164"))  # 41 characters

    def test_the_first_sound_is_sent_before_the_rest_is_made(self):
        made = []

        def sound():
            for chunk in (b"one", b"two", b"three"):
                made.append(chunk)
                yield chunk

        response = self.speak(answer(chunks=sound()))
        self.assertEqual(made, [b"one"])
        self.assertEqual(next(response.streaming_content), b"one")
        self.assertEqual(made, [b"one"])
        self.assertEqual(next(response.streaming_content), b"two")
        self.assertEqual(made, [b"one", b"two"])

    def test_a_listener_who_leaves_closes_the_connection(self):
        provider_answer = answer(chunks=[b"one", b"two"])
        self.sent.return_value = provider_answer
        audio = ElevenLabsTextToSpeechProvider().speak(TEXT).audio
        self.assertEqual(next(audio), b"one")
        provider_answer.close.assert_not_called()
        audio.close()  # as Django does when the browser is gone
        provider_answer.close.assert_called_once_with()

    def test_a_connection_that_breaks_ends_the_sound(self):
        with self.assertLogs("blip.voice.providers.elevenlabs", "WARNING") as logs:
            response = self.speak(answer(chunks=breaks_after(b"one")))
            self.assertEqual(b"".join(response.streaming_content), b"one")
        self.assertIn("ChunkedEncodingError", logs.output[0])

    @override_settings(BLIP_VOICE="")
    def test_without_a_setting_it_takes_the_first_voice_and_remembers_it(self):
        voices = answer(body={"voices": [{"voice_id": "mine"}, {"voice_id": "other"}]})
        sound = [answer(chunks=[b"one"]), answer(chunks=[b"one"])]
        self.assertEqual(self.speak(voices, sound[0]).status_code, 200)
        self.assertEqual(self.speak(sound[1]).status_code, 200)
        addresses = [call.args[1] for call in self.sent.call_args_list]
        self.assertEqual(
            [
                address.removeprefix("https://api.elevenlabs.io/v1/")
                for address in addresses
            ],
            ["voices", "text-to-speech/mine/stream", "text-to-speech/mine/stream"],
        )

    @override_settings(BLIP_VOICE="")
    def test_an_account_without_a_voice_is_a_503(self):
        with self.assertLogs("blip.voice.providers.elevenlabs", "WARNING"):
            self.assertEqual(self.speak(answer(body={"voices": []})).status_code, 503)

    def test_every_failure_is_a_503_and_never_shows_the_key(self):
        errors = requests.exceptions
        both = [
            answer(status=401, body={"detail": KEY}),
            answer(status=429, body={"detail": KEY}),
            answer(status=500, body={"detail": KEY}),
            answer(status=204),
            answer(status=302),
            errors.ConnectionError(KEY),
            errors.ReadTimeout(KEY),
            errors.InvalidHeader(KEY),
        ]
        no_token = [answer(body={}), answer(body=[]), answer()]
        no_token[2].json.side_effect = errors.JSONDecodeError(KEY, "", 0)
        no_sound = [answer(chunks=[]), answer(chunks=breaks_after())]
        for call, failures in (
            (self.listen, [*both, *no_token]),
            (self.speak, [*both, *no_sound]),
        ):
            for failure in failures:
                with (
                    self.subTest(call.__name__, failure=repr(failure)),
                    self.assertLogs(level="DEBUG") as ours,
                    self.assertLogs("django", "DEBUG") as web,
                ):
                    response = call(failure)
                    self.assert_error(response, 503, "provider_unavailable")
                    self.assertNotIn(KEY, response.content.decode())
                self.assertEqual(len(ours.output), 1)
                self.assertNotIn(KEY, str(ours.output + web.output))
        self.assertFalse(AIUsage.objects.exists())

    def test_an_answer_that_works_does_not_show_the_key(self):
        with self.assertNoLogs(level="INFO"):
            session = self.listen()
            speech = self.speak()
            sound = b"".join(speech.streaming_content)
        self.assertNotIn(KEY, session.content.decode() + str(session.headers))
        self.assertNotIn(KEY, sound.decode() + str(speech.headers))
