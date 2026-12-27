from datetime import datetime
from enum import StrEnum
from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, Field, StringConstraints, WithJsonSchema

from blip.area.cells import PATTERN, check_cell
from blip.area.models import Area
from blip.world.resources.base import ResourceSpec, Spec, UpdateSpec


class AreaState(StrEnum):
    waiting = "waiting"
    cutting = "cutting"
    ready = "ready"
    failed = "failed"


class AreaError(StrEnum):
    source_unavailable = "source_unavailable"
    too_big = "too_big"
    no_space = "no_space"


Cell = Annotated[
    str,
    AfterValidator(check_cell),
    WithJsonSchema({"type": "string", "pattern": PATTERN, "examples": ["10/518/352"]}),
]
NAME_LENGTH = 120
AreaName = Annotated[
    str, StringConstraints(strip_whitespace=True, max_length=NAME_LENGTH)
]


class AreaCreateSpec(ResourceSpec):
    """No `id`: the cell already says which area is meant."""

    __model__ = Area

    cell: Cell
    name: AreaName = ""


class AreaByNameSpec(Spec):
    name: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=2, max_length=NAME_LENGTH),
    ] = Field(description="A city or a place, with its country: `Lisbon, Portugal`.")


class AreaFoundSpec(Spec):
    """
    What the name was taken for, on the public map. No area is in it, also not that one is
    there already: an agent may not find out where somebody's areas are.
    """

    name: str
    address: str


class AreaUpdateSpec(UpdateSpec):
    __model__ = Area

    name: AreaName = None
    is_home: bool = None


class AreaReadSpec(ResourceSpec):
    __model__ = Area

    id: UUID
    cell: Cell
    name: AreaName
    state: AreaState
    error: AreaError | None = Field(description="Why it failed, and null otherwise.")
    bytes: int = Field(ge=0, description="The size of the file. 0 until it is ready.")
    file: str | None = Field(
        description="The path below /tiles/. A newer cut has another name.",
        examples=["areas/10-518-352-20261224.pmtiles"],
    )
    is_home: bool
    created_date: datetime
    modified_date: datetime
