"""Both routes, end to end through the API, with the fake providers."""

from decimal import Decimal
from unittest.mock import patch

from django.db import connection, transaction
from django.test import TransactionTestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from blip.ai.models import AIUsage
from blip.users.models import User
from blip.utils.exceptions import ProviderUnavailableError
from blip.utils.providers import Usage
from blip.utils.tests.base import BlipAPITestBase
from blip.voice.providers.base import Speech

TEXT = "Ferry at 6:40 AM, then the stall unlocks."


class VoiceRoutesTest(BlipAPITestBase):
    def post(self, name, body=None):
        # An error marks its transaction. Each request gets its own, as in production.
        with transaction.atomic():
            return self.client.post(reverse(name), body, format="json")

    def listen(self):
        return self.post("voice-session")

    def speak(self, text=TEXT):
        return self.post("voice-speak", {"text": text})

    def test_a_session_names_the_provider_of_the_settings(self):
        response = self.listen()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            list(response.data),
            ["provider", "token", "expires_at", "max_seconds", "options"],
        )
        self.assertEqual(response.data["provider"], "fake")
        self.assertEqual(response.data["token"], "fake-token")

    def test_speech_is_audio_that_nobody_keeps(self):
        response = self.speak()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "audio/wav")
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertTrue(b"".join(response.streaming_content).startswith(b"RIFF"))

    def test_both_routes_record_what_they_used(self):
        self.listen()
        self.speak()
        rows = AIUsage.objects.filter(owner=self.user).order_by("id")
        self.assertEqual(
            list(rows.values_list("kind", "provider", "model", "input_units")),
            [("stt", "fake", "fake-stt", 0), ("tts", "fake", "fake-tts", len(TEXT))],
        )

    def test_the_first_chunk_is_sent_before_the_provider_has_finished(self):
        steps = []

        def audio():
            yield b"first"
            steps.append("the provider goes on")
            yield b"second"

        speech = Speech(
            audio=audio(),
            content_type="audio/mpeg",
            usage=Usage(provider="scripted", model="scripted"),
        )
        with patch("blip.voice.views.get_text_to_speech_provider") as provider:
            provider.return_value.speak.return_value = speech
            response = self.speak()
        self.assertTrue(response.streaming)
        self.assertEqual(next(response.streaming_content), b"first")
        self.assertEqual(steps, [])
        self.assertEqual(next(response.streaming_content), b"second")

    def refused(self, status_code, error_type):
        """Neither route asks its provider, and nothing is recorded."""
        used = AIUsage.objects.count()
        with (
            patch("blip.voice.views.get_speech_to_text_provider") as ears,
            patch("blip.voice.views.get_text_to_speech_provider") as mouth,
        ):
            for call in (self.listen, self.speak):
                with self.subTest(call.__name__):
                    self.assert_error(call(), status_code, error_type)
        ears.assert_not_called()
        mouth.assert_not_called()
        self.assertEqual(AIUsage.objects.count(), used)

    @override_settings(BLIP_STT_PROVIDER="off", BLIP_TTS_PROVIDER="off")
    def test_off_gives_503(self):
        self.refused(503, "provider_unavailable")

    def test_at_the_limit_both_give_429(self):
        AIUsage.objects.create(
            owner=self.user,
            kind="brief",
            provider="fake",
            estimated_cost=Decimal(10),
        )
        self.refused(429, "spending_limit")

    def test_signed_out_gives_401(self):
        self.sign_out()
        self.refused(401, "not_authenticated")

    def test_a_text_is_1_to_400_characters(self):
        self.assertEqual(self.speak("a" * 400).status_code, 200)
        for text in ("", "a" * 401):
            with self.subTest(len(text)):
                self.assert_error(
                    self.speak(text), 400, "validation_error", loc=["text"]
                )


class PaidCallsTest(TransactionTestCase):
    """With real transactions, where an error rolls back what its request has saved."""

    def test_no_provider_is_called_inside_a_transaction(self):
        user = User.objects.create(username="owner", timezone="UTC", is_active=True)
        client = APIClient()
        client.force_authenticate(user)
        inside = []

        def provider():
            inside.append(connection.in_atomic_block)
            raise ProviderUnavailableError

        with (
            patch("blip.voice.views.get_speech_to_text_provider", provider),
            patch("blip.voice.views.get_text_to_speech_provider", provider),
        ):
            client.post(reverse("voice-session"))
            client.post(reverse("voice-speak"), {"text": TEXT}, format="json")
        self.assertEqual(inside, [False, False])
