from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework.views import APIView

from blip.voice.spec import SpeakSpec, VoiceSessionReadSpec
from blip.world.api.viewsets.base import StubMixin


class VoiceSessionView(StubMixin, APIView):
    @extend_schema(request=None, responses=VoiceSessionReadSpec)
    def post(self, request):
        """Get a short-lived token for live speech-to-text."""


class VoiceSpeakView(StubMixin, APIView):
    @extend_schema(request=SpeakSpec, responses={(200, "audio/*"): OpenApiTypes.BINARY})
    def post(self, request):
        """Turn a sentence into audio."""
