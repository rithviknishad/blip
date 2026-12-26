from pathlib import Path

from django.conf import settings
from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from blip.ai.checks import OPEN, check_brief, check_command
from blip.ai.prompting import user_message
from blip.ai.schemas import BRIEF_SCHEMA, COMMAND_SCHEMA
from blip.ai.service import ask
from blip.ai.spec import (
    AIBriefReadSpec,
    AIBriefRequestSpec,
    AICommandReadSpec,
    AICommandRequestSpec,
    AIServiceStatus,
    AIStatusReadSpec,
)
from blip.ai.usage import monthly_limit, spent_this_month
from blip.utils.exceptions import InvalidFieldError, ProviderUnavailableError

PROMPTS = Path(__file__).parent / "prompts"
COMMAND_PROMPT = (PROMPTS / "command.md").read_text(encoding="utf-8")
BRIEF_PROMPT = (PROMPTS / "brief.md").read_text(encoding="utf-8")


class AICommandView(APIView):
    @extend_schema(request=AICommandRequestSpec, responses=AICommandReadSpec)
    def post(self, request):
        """Turn a sentence into proposed commands. Changes nothing."""
        spec = AICommandRequestSpec.model_validate(request.data)
        if settings.BLIP_TEXT_PROVIDER == "off":
            raise ProviderUnavailableError
        answer = ask(
            request.user,
            "command",
            COMMAND_PROMPT,
            user_message(spec.snapshot, spec.text, spec.earlier),
            COMMAND_SCHEMA,
            lambda data: check_command(data, spec.snapshot, spec.text),
            think=True,
        )
        return Response(answer.model_dump(mode="json"))


class AIBriefView(APIView):
    @extend_schema(request=AIBriefRequestSpec, responses=AIBriefReadSpec)
    def post(self, request):
        """Say what is next and why."""
        spec = AIBriefRequestSpec.model_validate(request.data)
        if not any(m.status in OPEN for m in spec.snapshot.missions):
            raise InvalidFieldError("Nothing is left to choose.", loc=["snapshot"])
        if settings.BLIP_TEXT_PROVIDER == "off":
            raise ProviderUnavailableError
        answer = ask(
            request.user,
            "brief",
            BRIEF_PROMPT,
            user_message(spec.snapshot),
            BRIEF_SCHEMA,
            lambda data: check_brief(data, spec.snapshot),
            think=False,
        )
        return Response(answer.model_dump(mode="json"))


class AIStatusView(APIView):
    @extend_schema(responses=AIStatusReadSpec)
    def get(self, request):
        """Which AI services can be used now, and what was spent this month."""
        spent = spent_this_month(request.user)

        def state(name):
            if name == "off":
                return AIServiceStatus.off
            if spent >= monthly_limit():
                return AIServiceStatus.limit_reached
            return AIServiceStatus.ready

        status = AIStatusReadSpec(
            text=state(settings.BLIP_TEXT_PROVIDER),
            stt=state(settings.BLIP_STT_PROVIDER),
            tts=state(settings.BLIP_TTS_PROVIDER),
            spent_this_month=float(spent),
            monthly_limit=float(monthly_limit()),
        )
        return Response(status.model_dump(mode="json"))
