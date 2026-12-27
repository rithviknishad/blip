from datetime import date, timedelta

from drf_spectacular.utils import extend_schema
from rest_framework.decorators import action
from rest_framework.response import Response

from blip.security.authorization import AuthorizationController
from blip.utils.exceptions import InvalidFieldError
from blip.world.api.viewsets.base import (
    BaseViewSet,
    CreateMixin,
    DestroyMixin,
    ListMixin,
    RetrieveMixin,
    UpdateMixin,
)
from blip.world.api.viewsets.command import CommandMixin
from blip.world.api.viewsets.tick import TickMixin
from blip.world.models import Chapter
from blip.world.resources.chapter.spec import (
    ChapterCreateSpec,
    ChapterReadSpec,
    ChapterUpdateSpec,
    MoveReadSpec,
    MoveSpec,
)
from blip.world.resources.checklist import TickSpec
from blip.world.resources.event.spec import EventVerb
from blip.world.resources.mission.spec import MissionReadSpec
from blip.world.undo import clear_chapter_of_missions


class ChapterViewSet(
    TickMixin,
    CommandMixin,
    CreateMixin,
    RetrieveMixin,
    UpdateMixin,
    DestroyMixin,
    ListMixin,
    BaseViewSet,
):
    database_model = Chapter
    pydantic_model = ChapterCreateSpec
    pydantic_update_model = ChapterUpdateSpec
    pydantic_read_model = ChapterReadSpec
    command_target = "chapter"

    def get_queryset(self):
        chapters = AuthorizationController.call("get_chapters", self.request.user)
        return chapters.order_by("-id")

    def authorize_create(self, spec):
        self.authorize("can_create_chapter")

    def authorize_retrieve(self, instance):
        self.authorize("can_read_chapter", instance)

    def authorize_update(self, spec, instance):
        self.authorize("can_update_chapter", instance)

    def authorize_destroy(self, instance):
        self.authorize("can_delete_chapter", instance)

    def validate_data(self, spec, instance=None):
        spec.check_dates(instance)

    def perform_destroy(self, instance):
        """Its missions stay. The event lists them, so undo can put them back in it."""
        super().perform_destroy(instance)
        self.event.before["missions"] = clear_chapter_of_missions(
            instance, self.request.user
        )

    @extend_schema(request=TickSpec, responses=ChapterReadSpec)
    @action(detail=True, methods=["post"])
    def tick(self, request, *args, **kwargs):
        """Tick items of the checklist for a date, or take the ticks off."""
        return self.run_tick()

    @extend_schema(request=MoveSpec, responses=MoveReadSpec)
    @action(detail=True, methods=["post"])
    def move(self, request, *args, **kwargs):
        """Move the days of a chapter and of some of its missions, as one change."""
        return self.run_command(EventVerb.updated, self.handle_move)

    def handle_move(self):
        instance = self.get_object(for_update=True)
        self.authorize_update(None, instance)
        spec = MoveSpec.model_validate(self.request.data)
        missions = list(
            instance.missions.select_for_update(of=("self",))
            .filter(external_id__in=spec.missions)
            .select_related("place", "chapter")
            .prefetch_related("after")
            .order_by("id")
        )
        if len(missions) != len(set(spec.missions)):
            msg = "There is no such mission in this chapter."
            raise InvalidFieldError(msg, loc=["missions"])
        self.set_event_target(instance)
        self.event.before = {
            **self.snapshot(instance),
            "moved": [read_mission(mission) for mission in missions],
        }
        try:
            for item in [instance, *missions]:
                move_days(item, timedelta(days=spec.days))
        except OverflowError:
            msg = "There is no such day."
            raise InvalidFieldError(msg, loc=["days"]) from None
        for item in [instance, *missions]:
            item.updated_by = self.request.user
            item.save()
        return Response(
            {
                "chapter": self.serialize_retrieve(instance),
                "missions": [read_mission(mission) for mission in missions],
            }
        )


def read_mission(mission):
    return MissionReadSpec.serialize(mission).model_dump(mode="json")


def move_days(item, by):
    """The dates of a chapter or a mission. Weekdays and days of the month stay."""
    for field in ("starts_on", "ends_on", "due_on"):
        if getattr(item, field, None):
            setattr(item, field, getattr(item, field) + by)
    for day in getattr(item, "overrides", []):
        day["date"] = (date.fromisoformat(day["date"]) + by).isoformat()
