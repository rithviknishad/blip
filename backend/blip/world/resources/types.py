"""Field types shared by the specs. Each follows a convention in docs/contracts/README.md."""

import re
from datetime import date, datetime, time
from enum import StrEnum
from typing import Annotated

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BeforeValidator,
    Field,
    PlainSerializer,
    StringConstraints,
    WithJsonSchema,
)

HH_MM = r"^([01]\d|2[0-3]):[0-5]\d$"
YYYY_MM_DD = r"^\d{4}-\d{2}-\d{2}$"
LOCAL_MINUTE = r"^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$"


def _parse_time(value):
    if isinstance(value, time):
        return value
    if isinstance(value, str) and re.fullmatch(HH_MM, value):
        return time.fromisoformat(value)
    raise ValueError("Use a 24-hour time such as 06:40.")


def _only_iso_date(value):
    # Pydantic alone would also read a number as seconds since 1970.
    if isinstance(value, date) or (
        isinstance(value, str) and re.fullmatch(YYYY_MM_DD, value)
    ):
        return value
    raise ValueError("Use a date such as 2026-12-28.")


def _only_iso_instant(value):
    if isinstance(value, datetime) or (
        isinstance(value, str) and re.match(r"^\d{4}-\d{2}-\d{2}T", value)
    ):
        return value
    raise ValueError(
        "Use an instant with an offset, such as 2026-12-28T06:40:00+05:30."
    )


LocalTime = Annotated[
    time,
    BeforeValidator(_parse_time),
    PlainSerializer(lambda value: value.strftime("%H:%M"), return_type=str),
    WithJsonSchema({"type": "string", "pattern": HH_MM, "examples": ["06:40"]}),
]
LocalDate = Annotated[date, BeforeValidator(_only_iso_date)]
Instant = Annotated[AwareDatetime, BeforeValidator(_only_iso_instant)]

IsoDay = Annotated[int, Field(ge=1, le=7)]
IsoDays = Annotated[
    list[IsoDay],
    Field(min_length=1, description="1 is Monday, 7 is Sunday."),
    AfterValidator(lambda days: sorted(set(days))),
]
Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]


class CommandSource(StrEnum):
    form = "form"
    text = "text"
    voice = "voice"
    suggestion = "suggestion"
    map = "map"
    gps = "gps"
    agent = "agent"  # over MCP, with a key of its own
