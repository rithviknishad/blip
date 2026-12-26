import io
import wave

from django.test import SimpleTestCase, override_settings
from django.utils import timezone

from blip.voice.providers import (
    get_speech_to_text_provider,
    get_text_to_speech_provider,
)


class VoiceProvidersTest(SimpleTestCase):
    def test_speech_to_text_session(self):
        session = get_speech_to_text_provider().create_session(["Jetty"])
        self.assertGreater(session.expires_at, timezone.now())
        self.assertEqual(session.max_seconds, 180)
        self.assertEqual(session.usage.provider, "fake")
        self.assertNotIn(session.token, repr(session))

    def test_text_to_speech_is_audio_and_never_varies(self):
        first, second = (
            get_text_to_speech_provider().speak("Ferry at 6:40.") for _ in range(2)
        )
        audio = b"".join(first.audio)
        self.assertEqual(audio, b"".join(second.audio))
        self.assertEqual(first.content_type, "audio/wav")
        self.assertEqual(first.usage.input_units, 14)
        with wave.open(io.BytesIO(audio)) as sound:
            seconds = sound.getnframes() / sound.getframerate()
        self.assertAlmostEqual(seconds, first.usage.seconds)

    @override_settings(BLIP_STT_PROVIDER="other")
    def test_each_provider_has_its_own_setting(self):
        get_text_to_speech_provider()
        with self.assertRaisesMessage(Exception, "BLIP_STT_PROVIDER"):
            get_speech_to_text_provider()
