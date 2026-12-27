from datetime import datetime
from enum import StrEnum
from typing import Literal
from uuid import UUID

from blip.world.models.event import Event
from blip.world.resources.base import ResourceSpec, Spec
from blip.world.resources.types import CommandSource, Instant, LocalDate


class EventVerb(StrEnum):
    created = "created"
    updated = "updated"
    deleted = "deleted"
    started = "started"
    arrived = "arrived"
    completed = "completed"
    skipped = "skipped"
    undone = "undone"


class EventReadSpec(ResourceSpec):
    """`before` and `result` are left out on purpose. They stay on the server."""

    __model__ = Event

    id: UUID
    verb: EventVerb
    mission: UUID | None
    place: UUID | None
    chapter: UUID | None
    occurrence_date: LocalDate | None
    occurred_at: datetime
    source: CommandSource
    command_id: UUID
    batch_id: UUID | None
    reverts: UUID | None
    created_date: datetime

    @classmethod
    def perform_extra_serialization(cls, mapping, obj):
        """Lists should use select_related on these four."""
        super().perform_extra_serialization(mapping, obj)
        for link in ("mission", "place", "chapter", "reverts"):
            linked = getattr(obj, link)
            mapping[link] = linked.external_id if linked else None


class RecordSpec(Spec):
    verb: Literal["started", "arrived", "completed", "skipped"]
    occurrence_date: LocalDate


class EventFilterSpec(Spec):
    """The query of `GET event/`, besides `limit` and `offset`."""

    mission: UUID | None = None
    since: Instant | None = None
    verb: EventVerb | None = None
    for_status: bool = False
    counted: bool = False


class UndoSpec(Spec):
    scope: Literal["event", "batch"] = "event"


class UndoResultSpec(Spec):
    """The new `undone` events. `reverts` names the event that each one undid."""

    events: list[EventReadSpec]
