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


class SnapshotItemSpec(Spec):
    """Of a checklist. An item is like a title, so the AI may read it (ADR 0029)."""

    text: str
    ticked: bool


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
    # An app that was open during an update sends none of these three.
    chapter: UUID | None = None
    optional: bool = False
    checklist: list[SnapshotItemSpec] = []


class SnapshotChapterSpec(Spec):
    id: UUID
    title: str
    status: Literal["coming", "running"]
    in_focus: bool
    starts_on: LocalDate
    ends_on: LocalDate | None
    to_do: int = Field(ge=0, description="Missions that still have to be done in it.")
    checklist: list[SnapshotItemSpec]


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
    chapters: list[SnapshotChapterSpec] = []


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
    create_chapter = "create_chapter"
    update_chapter = "update_chapter"
    move_chapter = "move_chapter"
    delete_chapter = "delete_chapter"
    tick_items = "tick_items"
    save_place = "save_place"
    delete_place = "delete_place"
    start_navigation = "start_navigation"
    complete = "complete"
    skip = "skip"
    unlock_area = "unlock_area"
    remove_area = "remove_area"
    set_home_area = "set_home_area"
    undo = "undo"
    find_place = "find_place"
    list_missions = "list_missions"


class ProposedCommandSpec(Spec):
    name: CommandName
    args: dict = Field(description="Checked by the frontend: commands.schema.json.")


class NearbySpec(Spec):
    """
    A kind of place that they want to find around them. The app looks for it on the map
    itself, so nobody here learns where they are.
    """

    what: str = Field(
        min_length=1,
        max_length=40,
        description="In plural, as in '5 pharmacies on the map'.",
        examples=["food places"],
    )
    kinds: list[Annotated[str, StringConstraints(pattern=r"^[a-z][a-z_]{1,39}$")]] = (
        Field(
            min_length=1,
            max_length=12,
            description="Values of OpenStreetMap, such as `restaurant` or `pharmacy`.",
            examples=[["restaurant", "fast_food", "cafe"]],
        )
    )
    words: list[Annotated[str, StringConstraints(min_length=2, max_length=30)]] = Field(
        default=[],
        max_length=4,
        description="What the name or the cuisine has to say, any of them. Often none.",
        examples=[["biryani", "biriyani"]],
    )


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
    free_minutes: int | None = Field(
        default=None,
        ge=0,
        le=1440,
        description="Set when they have time to spare: the minutes they said, or 0 when "
        "they did not say how long. The app then looks for side missions.",
    )
    nearby: NearbySpec | None = Field(
        default=None,
        description="Set when they look for a kind of place around them. The app then "
        "finds the closest on the map, and says what it found.",
    )


class AIBriefRequestSpec(Spec):
    snapshot: SnapshotSpec


class AIBriefReadSpec(Spec):
    headline: str
    next_mission_id: UUID | None = Field(description="Null when nothing is left today.")
    reason: str
    order: list[UUID]


MAX_CANDIDATES = 20
MAX_SUGGESTIONS = 3
# Made up by the app for one request. An ID of OpenStreetMap would say where somebody is.
CandidateRef = Annotated[
    str, StringConstraints(pattern=r"^c\d{1,2}$"), Field(examples=["c1"])
]


class CandidateSpec(Spec):
    """A place that the app found, and that is open and close enough to go to."""

    ref: CandidateRef
    name: str = Field(min_length=1, max_length=120)
    category: PlaceCategory
    distance: (
        Annotated[str, StringConstraints(pattern=r"^about \d{1,4} (m|km)$")] | None
    ) = Field(description="Rough, such as 'about 700 m'. Null without a position.")
    open_until: LocalMinute | None = Field(description="Null when no hours are known.")


class AISuggestRequestSpec(Spec):
    snapshot: SnapshotSpec
    free_minutes: int = Field(ge=1, le=1440)
    candidates: list[CandidateSpec] = Field(min_length=1, max_length=MAX_CANDIDATES)


class SuggestionSpec(Spec):
    ref: CandidateRef
    title: str = Field(min_length=1, max_length=120)
    reason: str = Field(min_length=1, max_length=200)


class AISuggestReadSpec(Spec):
    """Offers. Nothing is saved: a mission is made only when they accept one."""

    suggestions: list[SuggestionSpec] = Field(max_length=MAX_SUGGESTIONS)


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
