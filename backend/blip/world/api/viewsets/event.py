from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.decorators import action

from blip.world.api.viewsets.base import BaseViewSet, ListMixin, StubMixin
from blip.world.api.viewsets.command import CommandMixin
from blip.world.models import Event
from blip.world.resources.event.spec import (
    EventReadSpec,
    EventVerb,
    UndoResultSpec,
    UndoSpec,
)


class EventViewSet(StubMixin, CommandMixin, ListMixin, BaseViewSet):
    database_model = Event
    pydantic_read_model = EventReadSpec

    @extend_schema(
        parameters=[
            OpenApiParameter("mission", OpenApiTypes.UUID),
            OpenApiParameter(
                "since", OpenApiTypes.DATETIME, description="Compared to `occurred_at`."
            ),
            OpenApiParameter("verb", OpenApiTypes.STR, enum=[*EventVerb]),
        ]
    )
    def list(self, request, *args, **kwargs):
        """Newest first."""

    @extend_schema(request=UndoSpec, responses=UndoResultSpec)
    @action(detail=True, methods=["post"])
    def undo(self, request, *args, **kwargs):
        """Undo one event, or its whole batch, newest first. All or nothing."""
