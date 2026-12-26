from datetime import date
from pathlib import Path

from django.conf import settings
from django.db import transaction
from django.utils.decorators import method_decorator
from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from blip.ai.checks import OPEN, check_brief, check_command, check_suggest
from blip.ai.prompting import suggest_message, user_message
from blip.ai.schemas import BRIEF_SCHEMA, COMMAND_SCHEMA, SUGGEST_SCHEMA
from blip.ai.service import ask
from blip.ai.spec import (
    AIBriefReadSpec,
    AIBriefRequestSpec,
    AICommandReadSpec,
    AICommandRequestSpec,
    AIServiceStatus,
    AIStatusReadSpec,
    AISuggestReadSpec,
    AISuggestRequestSpec,
)
from blip.ai.usage import monthly_limit, spent_this_month
from blip.utils.exceptions import InvalidFieldError, ProviderUnavailableError

PROMPTS = Path(__file__).parent / "prompts"


def check_real_dates(snapshot, candidates=()):
    """
    A date can match the pattern and still not exist, such as 30 February. Check each
    one here, so that the calendar and the checks never meet it.
    """
    dates = [(["snapshot", "now"], snapshot.now)]
    for i, mission in enumerate(snapshot.missions):
        for name in ("starts_at", "ends_at", "unlocks_at"):
            if value := getattr(mission, name):
                dates.append((["snapshot", "missions", i, name], value))
        for j, day in enumerate(mission.next_days):
            dates.append(
                (["snapshot", "missions", i, "next_days", j, "date"], day.date)
            )
    for i, candidate in enumerate(candidates):
        if candidate.open_until:
            dates.append((["candidates", i, "open_until"], candidate.open_until))
    for loc, value in dates:
        try:
            date.fromisoformat(str(value)[:10])
        except ValueError:
            raise InvalidFieldError("Use a real date.", loc=loc) from None


COMMAND_PROMPT = (PROMPTS / "command.md").read_text(encoding="utf-8")
BRIEF_PROMPT = (PROMPTS / "brief.md").read_text(encoding="utf-8")
SUGGEST_PROMPT = (PROMPTS / "suggest.md").read_text(encoding="utf-8")


# A failed request rolls back its transaction, so a paid call must not be in one.
@method_decorator(transaction.non_atomic_requests, name="dispatch")
class AICommandView(APIView):
    @extend_schema(request=AICommandRequestSpec, responses=AICommandReadSpec)
    def post(self, request):
        """Turn a sentence into proposed commands. Changes nothing."""
        spec = AICommandRequestSpec.model_validate(request.data)
        check_real_dates(spec.snapshot)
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


@method_decorator(transaction.non_atomic_requests, name="dispatch")
class AIBriefView(APIView):
    @extend_schema(request=AIBriefRequestSpec, responses=AIBriefReadSpec)
    def post(self, request):
        """Say what is next and why."""
        spec = AIBriefRequestSpec.model_validate(request.data)
        check_real_dates(spec.snapshot)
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


@method_decorator(transaction.non_atomic_requests, name="dispatch")
class AISuggestView(APIView):
    @extend_schema(request=AISuggestRequestSpec, responses=AISuggestReadSpec)
    def post(self, request):
        """Choose side missions for free time, out of the places given. Saves nothing."""
        spec = AISuggestRequestSpec.model_validate(request.data)
        check_real_dates(spec.snapshot, spec.candidates)
        if len({candidate.ref for candidate in spec.candidates}) < len(spec.candidates):
            raise InvalidFieldError("Use each ref once.", loc=["candidates"])
        if settings.BLIP_TEXT_PROVIDER == "off":
            raise ProviderUnavailableError
        answer = ask(
            request.user,
            "suggest",
            SUGGEST_PROMPT,
            suggest_message(spec),
            SUGGEST_SCHEMA,
            lambda data: check_suggest(data, spec),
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
