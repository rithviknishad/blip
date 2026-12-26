from django.conf import settings
from django.db import transaction
from django.http import StreamingHttpResponse
from django.utils import timezone
from django.utils.decorators import method_decorator
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from blip.ai.usage import check_limit, record_usage
from blip.utils.exceptions import ProviderUnavailableError
from blip.voice.providers import (
    get_speech_to_text_provider,
    get_text_to_speech_provider,
)
from blip.voice.spec import SpeakSpec, VoiceSessionReadSpec
from blip.voice.words import words_for


# A failed request rolls back its transaction, so a paid call must not be in one.
@method_decorator(transaction.non_atomic_requests, name="dispatch")
class VoiceSessionView(APIView):
    @extend_schema(request=None, responses=VoiceSessionReadSpec)
    def post(self, request):
        """Get a short-lived token for live speech-to-text."""
        if settings.BLIP_STT_PROVIDER == "off":
            raise ProviderUnavailableError
        check_limit(request.user)
        words = words_for(request.user)
        started_at = timezone.now()
        session = get_speech_to_text_provider().create_session(words)
        record_usage(request.user, "stt", session.usage, started_at)
        spec = VoiceSessionReadSpec(
            provider=settings.BLIP_STT_PROVIDER,
            token=session.token,
            expires_at=session.expires_at,
            max_seconds=session.max_seconds,
            options=session.options,
        )
        return Response(spec.model_dump(mode="json"))


@method_decorator(transaction.non_atomic_requests, name="dispatch")
class VoiceSpeakView(APIView):
    @extend_schema(request=SpeakSpec, responses={(200, "audio/*"): OpenApiTypes.BINARY})
    def post(self, request):
        """Turn a sentence into audio."""
        spec = SpeakSpec.model_validate(request.data)
        if settings.BLIP_TTS_PROVIDER == "off":
            raise ProviderUnavailableError
        check_limit(request.user)
        started_at = timezone.now()
        speech = get_text_to_speech_provider().speak(spec.text)
        record_usage(request.user, "tts", speech.usage, started_at)
        return StreamingHttpResponse(
            speech.audio,
            content_type=speech.content_type,
            headers={"Cache-Control": "no-store"},
        )
