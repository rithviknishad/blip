from drf_spectacular.utils import extend_schema
from rest_framework.decorators import action

from blip.world.api.viewsets.base import (
    BaseViewSet,
    CreateMixin,
    DestroyMixin,
    ListMixin,
    RetrieveMixin,
    StubMixin,
    UpdateMixin,
)
from blip.world.api.viewsets.command import CommandMixin
from blip.world.models import Mission
from blip.world.resources.event.spec import EventReadSpec, RecordSpec
from blip.world.resources.mission.spec import (
    MissionCreateSpec,
    MissionReadSpec,
    MissionUpdateSpec,
    SetDaysSpec,
)


class MissionViewSet(
    StubMixin,
    CommandMixin,
    CreateMixin,
    RetrieveMixin,
    UpdateMixin,
    DestroyMixin,
    ListMixin,
    BaseViewSet,
):
    database_model = Mission
    pydantic_model = MissionCreateSpec
    pydantic_update_model = MissionUpdateSpec
    pydantic_read_model = MissionReadSpec
    command_target = "mission"

    @extend_schema(request=SetDaysSpec, responses=MissionReadSpec)
    @action(detail=True, methods=["post"])
    def set_days(self, request, *args, **kwargs):
        """Set the times of single days. Merges by date."""

    @extend_schema(request=RecordSpec, responses=EventReadSpec)
    @action(detail=True, methods=["post"])
    def record(self, request, *args, **kwargs):
        """Record that a mission was started, arrived at, completed or skipped."""
