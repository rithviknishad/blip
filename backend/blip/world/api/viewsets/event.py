from datetime import timedelta
from uuid import uuid5

from django.db.models import Q
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.decorators import action
from rest_framework.response import Response

from blip.security.authorization import AuthorizationController
from blip.utils.exceptions import AlreadyUndoneError
from blip.world.api.viewsets.base import BaseViewSet, ListMixin
from blip.world.api.viewsets.command import CommandMixin
from blip.world.models import Event
from blip.world.resources.event.spec import (
    EventFilterSpec,
    EventReadSpec,
    EventVerb,
    UndoResultSpec,
    UndoSpec,
)
from blip.world.undo import undo_changes

PAGE_PARAMETERS = {"limit", "offset"}
# A turn of a repeating mission is over long before this.
STATUS_WINDOW = timedelta(days=40)


class EventViewSet(CommandMixin, ListMixin, BaseViewSet):
    database_model = Event
    pydantic_read_model = EventReadSpec
    # Whether this list is for adding things up, not for reading what is new.
    counted = False

    def get_queryset(self):
        events = AuthorizationController.call("get_events", self.request.user)
        if self.action == "list":
            events = self.filter_events(events)
        links = events.select_related("mission", "place", "chapter", "reverts")
        if self.counted:
            # New ones come last, so no page changes while the next one is loaded.
            return links.order_by("occurred_at", "id")
        return links.order_by("-occurred_at", "-id")

    def filter_events(self, events):
        query = self.request.query_params
        spec = EventFilterSpec.model_validate(
            {name: query[name] for name in query if name not in PAGE_PARAMETERS}
        )
        if spec.mission:
            events = events.filter(mission__external_id=spec.mission)
        if spec.since:
            events = events.filter(occurred_at__gte=spec.since)
        if spec.verb:
            events = events.filter(verb=spec.verb)
        if spec.for_status:
            recent = Q(occurred_at__gte=timezone.now() - STATUS_WINDOW)
            events = events.filter(recent | Q(mission__recurrence__type="once"))
        if spec.counted:
            self.counted = True
            events = events.filter(reverted_by=None).exclude(verb=EventVerb.undone)
        return events

    def serialize_list(self, instance):
        event = super().serialize_list(instance)
        if self.counted:
            # The client cannot look up a mission that was deleted.
            mission = instance.mission
            event["kind"] = mission.kind if mission else None
            event["optional"] = bool(
                mission and mission.optional and mission.chapter_id
            )
        return event

    @extend_schema(
        parameters=[
            OpenApiParameter("mission", OpenApiTypes.UUID),
            OpenApiParameter(
                "since",
                OpenApiTypes.DATETIME,
                description="Compared to `occurred_at`. The instant itself is included.",
            ),
            OpenApiParameter("verb", OpenApiTypes.STR, enum=[*EventVerb]),
            OpenApiParameter(
                "for_status",
                OpenApiTypes.BOOL,
                description="Only what can still change a status: the last 40 days, "
                "and everything about missions that happen once.",
            ),
            OpenApiParameter(
                "counted",
                OpenApiTypes.BOOL,
                description="Only what was not undone, oldest first. Each event also "
                "has the `kind` of its mission, which may be deleted by now, and whether that "
                "was `optional` in a chapter.",
            ),
        ]
    )
    def list(self, request, *args, **kwargs):
        """Newest first, except with `counted`."""
        return super().list(request, *args, **kwargs)

    @extend_schema(request=UndoSpec, responses=UndoResultSpec)
    @action(detail=True, methods=["post"])
    def undo(self, request, *args, **kwargs):
        """Undo one event, or its whole batch, newest first. All or nothing."""
        return self.run_command(EventVerb.undone, self.handle_undo)

    def handle_undo(self):
        spec = UndoSpec.model_validate(self.request.data)
        events = self.events_to_undo(self.get_object(for_update=True), spec.scope)
        undone = [self.event, *(self.next_event(event) for event in events[1:])]
        for new, event in zip(undone, events, strict=True):
            self.authorize("can_undo_event", event)
            undo_changes(event, self.request.user)
            new.reverts = event
            new.mission, new.place = event.mission, event.place
            new.chapter = event.chapter
            new.occurrence_date = event.occurrence_date
            new.save()
        body = UndoResultSpec(events=[EventReadSpec.serialize(new) for new in undone])
        return Response(body.model_dump(mode="json"))

    def events_to_undo(self, event, scope):
        """Newest first. A batch leaves out what was already undone on its own."""
        events = [event]
        if scope == "batch" and event.batch_id and event.verb != EventVerb.undone:
            batch = self.get_queryset().filter(batch_id=event.batch_id)
            events = batch.select_for_update(of=("self",))
        reverted = set(
            Event.objects.filter(reverts__in=[item.pk for item in events]).values_list(
                "reverts_id", flat=True
            )
        )
        events = [
            item
            for item in events
            if item.verb != EventVerb.undone and item.pk not in reverted
        ]
        if not events:
            raise AlreadyUndoneError
        return events

    def next_event(self, event):
        """
        One command undoes a whole batch, but every event needs its own command ID.
        It is derived, so sending the command again finds the same ones.
        """
        first = self.event
        return Event(
            owner=first.owner,
            created_by=first.created_by,
            updated_by=first.updated_by,
            verb=EventVerb.undone,
            source=first.source,
            occurred_at=first.occurred_at,
            command_id=uuid5(first.command_id, str(event.external_id)),
            batch_id=first.batch_id,
        )
