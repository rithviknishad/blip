from enum import StrEnum

from pydantic import Field

from blip.world.resources.base import Spec
from blip.world.resources.place.spec import Latitude, Longitude, PlaceCategory


class PlaceSearchResultSpec(Spec):
    name: str
    address: str
    latitude: Latitude
    longitude: Longitude
    category: PlaceCategory
    osm_id: str


class PlaceSearchReadSpec(Spec):
    results: list[PlaceSearchResultSpec] = Field(max_length=8)


class NearbyKind(StrEnum):
    """What may be a side mission."""

    park = "park"
    viewpoint = "viewpoint"
    cafe = "cafe"
    museum = "museum"
    market = "market"


MAX_NEARBY = 20


class PlacesNearbyReadSpec(Spec):
    results: list[PlaceSearchResultSpec] = Field(max_length=MAX_NEARBY)
