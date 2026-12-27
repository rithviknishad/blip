from drf_spectacular.utils import extend_schema
from rest_framework.decorators import action
from rest_framework.response import Response

from blip.security.authorization import AuthorizationController
from blip.utils.exceptions import CycleError, InvalidFieldError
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
from blip.world.models import Mission
from blip.world.resources.checklist import TickSpec
from blip.world.resources.event.spec import EventReadSpec, EventVerb, RecordSpec
from blip.world.resources.mission.spec import (
    MissionCreateSpec,
    MissionReadSpec,
    MissionUpdateSpec,
    SetDaysSpec,
)
from blip.world.undo import set_after, waits_for_itself


class MissionViewSet(
    TickMixin,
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
    # The missions this request waits for. None when `after` is not being changed.
    after = None

    def get_queryset(self):
        missions = AuthorizationController.call("get_missions", self.request.user)
        return (
            missions.select_related("place", "chapter")
            .prefetch_related("after")
            .order_by("-id")
        )

    def authorize_create(self, spec):
        self.authorize("can_create_mission")

    def authorize_retrieve(self, instance):
        self.authorize("can_read_mission", instance)

    def authorize_update(self, spec, instance):
        self.authorize("can_update_mission", instance)

    def authorize_destroy(self, instance):
        self.authorize("can_delete_mission", instance)

    def validate_data(self, spec, instance=None):
        spec.check_dates(instance)
        if instance is None:
            self.after = self.resolve_after(spec.after or [], spec.id)
        elif "after" in spec.model_fields_set:
            self.after = self.resolve_after(spec.after or [], instance.external_id)
        else:
            self.after = None

    def resolve_after(self, ids, own_id):
        if own_id in ids:
            raise CycleError(loc=["after"])
        if not ids:
            return []
        user = self.request.user
        # Two missions that link at once wait for each other's lock, so neither can
        # close a cycle that the other one does not see.
        list(
            Mission.objects.select_for_update()
            .filter(owner=user)
            .order_by("id")
            .values_list("id", flat=True)
        )
        missions = list(Mission.objects.filter(owner=user, external_id__in=ids))
        if len(missions) != len(set(ids)):
            raise InvalidFieldError("There is no such mission.", loc=["after"])
        if waits_for_itself(missions, own_id):
            raise CycleError(loc=["after"])
        return missions

    def get_object(self, for_update=False):
        if for_update and "after" in self.request.data:
            # Every update of `after` takes the locks in the same order, so two of them
            # cannot wait for each other.
            list(
                Mission.objects.select_for_update()
                .filter(owner=self.request.user)
                .order_by("id")
                .values_list("id", flat=True)
            )
        return super().get_object(for_update=for_update)

    def perform_create(self, instance):
        super().perform_create(instance)
        if self.after is not None:
            set_after(instance, self.after)

    def perform_update(self, instance):
        super().perform_update(instance)
        if self.after is not None:
            set_after(instance, self.after)
        # The answer must show the new links, not the ones loaded before the change.
        instance._prefetched_objects_cache = {}  # noqa: SLF001

    @extend_schema(request=SetDaysSpec, responses=MissionReadSpec)
    @action(detail=True, methods=["post"])
    def set_days(self, request, *args, **kwargs):
        """Set the times of single days. Merges by date."""
        return self.run_command(EventVerb.updated, self.handle_set_days)

    def handle_set_days(self):
        instance = self.get_object(for_update=True)
        self.authorize_update(None, instance)
        spec = SetDaysSpec.model_validate(self.request.data)
        if instance.recurrence["type"] == "once":
            msg = "Only a repeating mission has times for single days."
            raise InvalidFieldError(msg, loc=["days"])
        self.set_event_target(instance)
        self.event.before = self.snapshot(instance)
        stored = {entry["date"]: entry for entry in instance.overrides}
        for day in spec.days:
            entry = day.model_dump(mode="json")
            stored[entry["date"]] = entry
        instance.overrides = sorted(stored.values(), key=lambda entry: entry["date"])
        instance.updated_by = self.request.user
        instance.save()
        return Response(self.serialize_retrieve(instance))

    @extend_schema(request=TickSpec, responses=MissionReadSpec)
    @action(detail=True, methods=["post"])
    def tick(self, request, *args, **kwargs):
        """Tick items of the checklist for a date, or take the ticks off."""
        return self.run_tick()

    @extend_schema(request=RecordSpec, responses=EventReadSpec)
    @action(detail=True, methods=["post"])
    def record(self, request, *args, **kwargs):
        """Record that a mission was started, arrived at, completed or skipped."""
        spec = RecordSpec.model_validate(request.data)
        return self.run_command(spec.verb, lambda: self.handle_record(spec))

    def handle_record(self, spec):
        instance = self.get_object()
        self.authorize_update(None, instance)
        if spec.verb == EventVerb.arrived and self.request.user.agent_key:
            msg = "Only the app knows when somebody arrives."
            raise InvalidFieldError(msg, loc=["verb"])
        self.event.mission = instance
        self.event.occurrence_date = spec.occurrence_date
        body = EventReadSpec.serialize(self.event).model_dump(mode="json")
        return Response(body)
