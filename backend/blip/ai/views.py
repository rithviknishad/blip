from drf_spectacular.utils import extend_schema
from rest_framework.views import APIView

from blip.ai.spec import (
    AIBriefReadSpec,
    AIBriefRequestSpec,
    AICommandReadSpec,
    AICommandRequestSpec,
    AIStatusReadSpec,
)
from blip.world.api.viewsets.base import StubMixin


class AICommandView(StubMixin, APIView):
    @extend_schema(request=AICommandRequestSpec, responses=AICommandReadSpec)
    def post(self, request):
        """Turn a sentence into proposed commands. Changes nothing."""


class AIBriefView(StubMixin, APIView):
    @extend_schema(request=AIBriefRequestSpec, responses=AIBriefReadSpec)
    def post(self, request):
        """Say what is next and why."""


class AIStatusView(StubMixin, APIView):
    @extend_schema(responses=AIStatusReadSpec)
    def get(self, request):
        """Which AI services can be used now, and what was spent this month."""
