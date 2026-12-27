from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, Field

from blip.utils.exceptions import InvalidFieldError
from blip.world.models.chapter import Chapter
from blip.world.resources.base import CreateSpec, ResourceSpec, Spec, UpdateSpec
from blip.world.resources.checklist import (
    Checklist,
    ChecklistWrite,
    ChecklistWriteMixin,
)
from blip.world.resources.mission.spec import MissionReadSpec
from blip.world.resources.types import Instant, LocalDate, Name

# Read back as it was answered, whatever offset it was sent with.
Moment = Annotated[Instant, AfterValidator(lambda value: value.astimezone(UTC))]
YEAR = 366
MAX_MOVED = 200


class ChapterBaseSpec(ResourceSpec):
    __model__ = Chapter

    title: Name
    starts_on: LocalDate
    ends_on: LocalDate | None = Field(default=None, description="The last day.")
    focused_at: Moment | None = Field(
        default=None, description="When the user put it in focus."
    )
    ended_at: Moment | None = Field(
        default=None, description="When the user ended it, before all was done."
    )
    checklist: ChecklistWrite = []


class ChapterWriteMixin(ChecklistWriteMixin):
    def check_dates(self, stored=None):
        """Uses the sent value or else the stored one, so call it from `validate_data`."""

        def current(field):
            if stored is None or field in self.model_fields_set:
                return getattr(self, field)
            return getattr(stored, field)

        if current("ends_on") and current("ends_on") < current("starts_on"):
            msg = "The last day is before the first day."
            raise InvalidFieldError(msg, loc=["ends_on"])


class ChapterCreateSpec(ChapterWriteMixin, ChapterBaseSpec, CreateSpec):
    pass


class ChapterUpdateSpec(ChapterWriteMixin, UpdateSpec):
    """Missions move along only with `move`."""

    __model__ = Chapter

    title: Name = None
    starts_on: LocalDate = None
    ends_on: LocalDate | None = None
    focused_at: Moment | None = None
    ended_at: Moment | None = None
    checklist: ChecklistWrite = None


class ChapterReadSpec(ChapterBaseSpec):
    id: UUID
    checklist: Checklist
    created_date: datetime
    modified_date: datetime


def _not_nothing(days):
    if days == 0:
        raise ValueError("Move it by at least one day.")
    return days


class MoveSpec(Spec):
    days: Annotated[int, Field(ge=-YEAR, le=YEAR), AfterValidator(_not_nothing)]
    missions: list[UUID] = Field(
        default=[],
        max_length=MAX_MOVED,
        description="Those that move along. The app leaves out what is finished.",
    )


class MoveReadSpec(Spec):
    chapter: ChapterReadSpec
    missions: list[MissionReadSpec]
