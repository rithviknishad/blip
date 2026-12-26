from datetime import datetime
from enum import StrEnum
from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, Field

from blip.world.models.place import Place
from blip.world.resources.base import CreateSpec, ResourceSpec, Spec, UpdateSpec
from blip.world.resources.types import IsoDays, LocalTime, Name


class PlaceCategory(StrEnum):
    home = "home"
    work = "work"
    food = "food"
    shop = "shop"
    service = "service"
    transport = "transport"
    outdoors = "outdoors"
    culture = "culture"
    health = "health"
    other = "other"


class PlaceSource(StrEnum):
    pin = "pin"
    current_location = "current_location"
    osm = "osm"


class OpeningRule(Spec):
    """If `close` is not later than `open`, the place closes on the next day."""

    days: IsoDays
    open: LocalTime
    close: LocalTime


# A phone reports far more digits than its position is worth. 6 decimals is 11 cm.
SixDecimals = AfterValidator(lambda value: round(value, 6))
Latitude = Annotated[float, Field(ge=-90, le=90, allow_inf_nan=False), SixDecimals]
Longitude = Annotated[float, Field(ge=-180, le=180, allow_inf_nan=False), SixDecimals]
Aliases = Annotated[list[Name], Field(max_length=10)]
ArrivalRadius = Annotated[int, Field(ge=20, le=1000)]


class PlaceBaseSpec(ResourceSpec):
    __model__ = Place

    name: Name
    aliases: Aliases = []
    latitude: Latitude
    longitude: Longitude
    arrival_radius_m: ArrivalRadius = 100
    category: PlaceCategory = PlaceCategory.other
    opening_rules: list[OpeningRule] = Field([], description="Empty is always open.")
    source: PlaceSource
    notes: str = ""


class PlaceCreateSpec(PlaceBaseSpec, CreateSpec):
    pass


class PlaceUpdateSpec(UpdateSpec):
    __model__ = Place

    name: Name = None
    aliases: Aliases = None
    latitude: Latitude = None
    longitude: Longitude = None
    arrival_radius_m: ArrivalRadius = None
    category: PlaceCategory = None
    opening_rules: list[OpeningRule] = None
    source: PlaceSource = None
    notes: str = None


class PlaceReadSpec(PlaceBaseSpec):
    id: UUID
    created_date: datetime
    modified_date: datetime
