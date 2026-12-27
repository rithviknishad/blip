from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, Field, StringConstraints

from blip.utils.exceptions import InvalidFieldError
from blip.world.models.chapter import Chapter
from blip.world.models.mission import Mission
from blip.world.models.place import Place
from blip.world.resources.base import CreateSpec, ResourceSpec, Spec, UpdateSpec
from blip.world.resources.checklist import (
    Checklist,
    ChecklistWrite,
    ChecklistWriteMixin,
)
from blip.world.resources.types import IsoDays, LocalDate, LocalTime


class MissionKind(StrEnum):
    main = "main"
    chore = "chore"
    exploration = "exploration"


Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]
Every = Annotated[int, Field(ge=1, le=52)]


class RepeatOnce(Spec):
    type: Literal["once"]


class RepeatDaily(Spec):
    type: Literal["daily"]
    every: Every = 1


class RepeatWeekly(Spec):
    type: Literal["weekly"]
    every: Every = 1
    days: IsoDays


class RepeatMonthly(Spec):
    """In a shorter month, `day_of_month` means the last day."""

    type: Literal["monthly"]
    every: Every = 1
    day_of_month: int = Field(ge=1, le=31)


class RepeatRoster(Spec):
    """Happens only on the dates in `overrides`."""

    type: Literal["roster"]


Recurrence = Annotated[
    RepeatOnce | RepeatDaily | RepeatWeekly | RepeatMonthly | RepeatRoster,
    Field(discriminator="type"),
]


class DayOverride(Spec):
    """Replaces both window times on one date. A window may end on the next day."""

    date: LocalDate
    window_start: LocalTime | None = None
    window_end: LocalTime | None = None
    cancelled: bool = False


def _one_per_date(days):
    dates = [day.date for day in days]
    if len(dates) != len(set(dates)):
        raise ValueError("Send each date once.")
    return sorted(days, key=lambda day: day.date)


Overrides = Annotated[list[DayOverride], AfterValidator(_one_per_date)]
After = Annotated[
    list[UUID],
    AfterValidator(lambda ids: list(dict.fromkeys(ids))),
    Field(max_length=10, description="Missions that must be settled first."),
]
EstimateMinutes = Annotated[int, Field(ge=1, le=1440)]


class MissionBaseSpec(ResourceSpec):
    __model__ = Mission

    title: Title
    kind: MissionKind
    place: UUID | None = None
    starts_on: LocalDate
    ends_on: LocalDate | None = None
    due_on: LocalDate | None = None
    window_start: LocalTime | None = None
    window_end: LocalTime | None = None
    recurrence: Recurrence = Field(default_factory=lambda: RepeatOnce(type="once"))
    after: After = []
    estimate_minutes: EstimateMinutes | None = None
    notes: str = ""
    chapter: UUID | None = None
    optional: bool = Field(
        default=False, description="Its chapter is complete without it."
    )
    checklist: ChecklistWrite = []


class MissionWriteMixin(ChecklistWriteMixin):
    """
    What create and update share.

    `after` is not saved here, because a many-to-many link needs a saved mission. The
    viewset sets it, and checks its owner and cycles.
    """

    def check_dates(self, stored=None):
        """
        The rules that compare fields, using the sent value or else the stored one.
        Call it from `validate_data`: the spec alone cannot see the stored values.
        """

        def current(field):
            if stored is None or field in self.model_fields_set:
                return getattr(self, field)
            return getattr(stored, field)

        recurrence = current("recurrence")
        if isinstance(recurrence, Spec):
            recurrence = recurrence.model_dump()

        if recurrence["type"] == "once":
            if current("ends_on"):
                msg = "Only a repeating mission has a last day."
                raise InvalidFieldError(msg, loc=["ends_on"])
            if current("due_on") and current("due_on") < current("starts_on"):
                msg = "The due date is before the start date."
                raise InvalidFieldError(msg, loc=["due_on"])
        else:
            if current("due_on"):
                msg = "Only a mission that happens once has a due date."
                raise InvalidFieldError(msg, loc=["due_on"])
            if current("ends_on") and current("ends_on") < current("starts_on"):
                msg = "The last day is before the start date."
                raise InvalidFieldError(msg, loc=["ends_on"])

    def perform_extra_deserialization(self, is_update, obj):
        if obj.recurrence["type"] == "once":
            # Its times for single days have no meaning now. Undo brings them back.
            obj.overrides = []
        for link, model in (("place", Place), ("chapter", Chapter)):
            if link not in self.model_fields_set:
                continue
            wanted = getattr(self, link)
            found = None
            if wanted is not None:
                found = model.objects.filter(
                    owner=obj.owner, external_id=wanted
                ).first()
                if found is None:
                    msg = f"There is no such {link}."
                    raise InvalidFieldError(msg, loc=[link])
            setattr(obj, link, found)


class MissionCreateSpec(MissionWriteMixin, MissionBaseSpec, CreateSpec):
    pass


class MissionUpdateSpec(MissionWriteMixin, UpdateSpec):
    """Times for single days change through `set_days`."""

    __model__ = Mission

    title: Title = None
    kind: MissionKind = None
    place: UUID | None = None
    starts_on: LocalDate = None
    ends_on: LocalDate | None = None
    due_on: LocalDate | None = None
    window_start: LocalTime | None = None
    window_end: LocalTime | None = None
    recurrence: Recurrence = None
    after: After = None
    estimate_minutes: EstimateMinutes | None = None
    notes: str = None
    chapter: UUID | None = None
    optional: bool = None
    checklist: ChecklistWrite = None


class MissionReadSpec(MissionBaseSpec):
    id: UUID
    overrides: Overrides
    checklist: Checklist
    created_date: datetime
    modified_date: datetime

    @classmethod
    def perform_extra_serialization(cls, mapping, obj):
        """
        Lists should use select_related("place", "chapter") and prefetch_related("after").
        """
        super().perform_extra_serialization(mapping, obj)
        mapping["place"] = obj.place.external_id if obj.place else None
        mapping["chapter"] = obj.chapter.external_id if obj.chapter else None
        mapping["after"] = sorted(mission.external_id for mission in obj.after.all())


class SetDaysSpec(Spec):
    """Merges by date. A date that is not sent keeps its times."""

    days: Annotated[Overrides, Field(min_length=1, max_length=62)]
