from enum import StrEnum
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints

from blip.world.resources.base import Spec
from blip.world.resources.mission.spec import EstimateMinutes, MissionKind
from blip.world.resources.place.spec import PlaceCategory
from blip.world.resources.types import (
    LOCAL_MINUTE,
    CommandSource,
    LocalDate,
    LocalTime,
)

LocalMinute = Annotated[
    str, StringConstraints(pattern=LOCAL_MINUTE), Field(examples=["2026-12-28T06:40"])
]


class MissionStatus(StrEnum):
    """Worked out by the frontend engine. The server only reads it."""

    dormant = "dormant"
    done = "done"
    skipped = "skipped"
    active = "active"
    missed = "missed"
    locked = "locked"
    upcoming = "upcoming"
    overdue = "overdue"
    available = "available"


class SnapshotDaySpec(Spec):
    date: LocalDate
    start: LocalTime | None
    end: LocalTime | None


class SnapshotMissionSpec(Spec):
    id: UUID
    title: str
    kind: MissionKind
    status: MissionStatus
    reason: Literal["waiting_for", "place_closed"] | None
    waiting_for: list[UUID]
    starts_at: LocalMinute | None
    ends_at: LocalMinute | None
    unlocks_at: LocalMinute | None
    repeats: Literal["once", "daily", "weekly", "monthly", "roster"]
    next_days: list[SnapshotDaySpec]
    place: str | None = Field(description="The name, not the ID.")
    distance: str | None = Field(description="Rough, such as 'about 2 km'.")
    estimate_minutes: EstimateMinutes | None


class SnapshotPlaceSpec(Spec):
    id: UUID
    name: str
    aliases: list[str]
    category: PlaceCategory
    distance: str | None


class SnapshotSpec(Spec):
    """
    All that the AI sees. Unknown keys are errors, so that a coordinate, a note or an
    address added by mistake is refused instead of sent on.
    """

    now: LocalMinute
    weekday: Literal[
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    ]
    timezone: str
    missions: list[SnapshotMissionSpec]
    places: list[SnapshotPlaceSpec]


class EarlierTurnSpec(Spec):
    text: str = Field(min_length=1, max_length=2000)
    question: str = Field(min_length=1, max_length=300)


class AICommandRequestSpec(Spec):
    text: str = Field(min_length=1, max_length=2000)
    earlier: list[EarlierTurnSpec] = Field(
        default=[],
        max_length=3,
        description="What was said and asked before, when `text` answers a question.",
    )
    snapshot: SnapshotSpec
    source: CommandSource


class CommandName(StrEnum):
    create_mission = "create_mission"
    update_mission = "update_mission"
    set_days = "set_days"
    delete_mission = "delete_mission"
    save_place = "save_place"
    delete_place = "delete_place"
    start_navigation = "start_navigation"
    complete = "complete"
    skip = "skip"
    undo = "undo"
    find_place = "find_place"
    list_missions = "list_missions"


class ProposedCommandSpec(Spec):
    name: CommandName
    args: dict = Field(description="Checked by the frontend: commands.schema.json.")


class AICommandReadSpec(Spec):
    """
    When one more fact is needed, `question` is set, and `commands` is empty or holds one
    `find_place`, whose results the app offers as answers.
    """

    commands: list[ProposedCommandSpec]
    reply: str
    question: str | None
    options: list[str] = Field(
        max_length=4,
        description="Short answers to `question`, ready to send as `text`.",
    )
    mission_id: UUID | None = Field(
        description="The mission that `reply` is about. The app opens it."
    )


class AIBriefRequestSpec(Spec):
    snapshot: SnapshotSpec


class AIBriefReadSpec(Spec):
    headline: str
    next_mission_id: UUID | None = Field(description="Null when nothing is left today.")
    reason: str
    order: list[UUID]


class AIServiceStatus(StrEnum):
    ready = "ready"
    off = "off"
    limit_reached = "limit_reached"


class AIStatusReadSpec(Spec):
    text: AIServiceStatus
    stt: AIServiceStatus
    tts: AIServiceStatus
    spent_this_month: float
    monthly_limit: float
