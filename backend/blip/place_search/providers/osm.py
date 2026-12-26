import time

import requests
from django.core.cache import cache
from pydantic import ValidationError

from blip.place_search.providers.base import PlaceSearchProvider
from blip.place_search.spec import PlaceSearchResultSpec
from blip.utils.exceptions import ProviderUnavailableError

PHOTON_URL = "https://photon.komoot.io/api/"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
HEADERS = {"User-Agent": "blip-map/1.0"}
TIMEOUT_SECONDS = 5
LIMIT = 8
BOX_DEGREES = 0.5  # Each side of the centre of the map
ADDRESS_MAX_LENGTH = 200
NOMINATIM_KEY = "place-search:nominatim"
OSM_TYPE_NAMES = {"N": "node", "W": "way", "R": "relation"}


class ServiceFailedError(Exception):
    """One service did not answer usefully. Internal: the caller decides what it means."""


class OsmPlaceSearchProvider(PlaceSearchProvider):
    """Asks Photon first, then Nominatim. Sends the query and the map centre, nothing else."""

    def search(self, query, near):
        try:
            photon = self._photon(query, near)
        except ServiceFailedError:
            photon = None
        if photon:
            return photon

        try:
            nominatim = self._nominatim(query, near)
        except ServiceFailedError:
            if photon is None:  # Both failed
                raise ProviderUnavailableError from None
            return []  # Photon answered with nothing, Nominatim failed
        return nominatim or []

    def _photon(self, query, near):
        params = {"q": query, "limit": LIMIT, "lang": "en"}
        if near:
            lat, lon = near
            params |= {"lat": lat, "lon": lon, "bbox": photon_box(lat, lon)}
        data = self._get(PHOTON_URL, params)
        try:
            features = data["features"]
            return [
                result
                for feature in features
                if (result := photon_result(feature)) is not None
            ]
        except (AttributeError, KeyError, TypeError, ValueError) as error:
            raise ServiceFailedError from error

    def _nominatim(self, query, near):
        params = {
            "q": query,
            "format": "jsonv2",
            "limit": LIMIT,
            "accept-language": "en",
        }
        if near:
            lat, lon = near
            params |= {"viewbox": nominatim_viewbox(lat, lon), "bounded": 1}
        wait_for_nominatim_turn()
        data = self._get(NOMINATIM_URL, params)
        try:
            return [
                result
                for item in data
                if (result := nominatim_result(item)) is not None
            ]
        except (AttributeError, KeyError, TypeError, ValueError) as error:
            raise ServiceFailedError from error

    def _get(self, url, params):
        try:
            response = requests.get(
                url, params=params, headers=HEADERS, timeout=TIMEOUT_SECONDS
            )
        except requests.RequestException as error:
            raise ServiceFailedError from error
        if response.status_code != 200:  # noqa: PLR2004
            raise ServiceFailedError
        try:
            return response.json()
        except ValueError as error:
            raise ServiceFailedError from error


def photon_box(lat, lon):
    west, south = round(lon - BOX_DEGREES, 6), round(lat - BOX_DEGREES, 6)
    east, north = round(lon + BOX_DEGREES, 6), round(lat + BOX_DEGREES, 6)
    return f"{west},{south},{east},{north}"


def nominatim_viewbox(lat, lon):
    west, south = round(lon - BOX_DEGREES, 6), round(lat - BOX_DEGREES, 6)
    east, north = round(lon + BOX_DEGREES, 6), round(lat + BOX_DEGREES, 6)
    return f"{west},{north},{east},{south}"


def wait_for_nominatim_turn():
    """Nominatim allows one request a second. Wait once if another one just went."""
    if not cache.add(NOMINATIM_KEY, 1, timeout=1):
        time.sleep(1)


def photon_result(feature):
    """None for a place that cannot be shown: no name, or an unknown kind of OSM object."""
    properties = feature["properties"]
    name = properties.get("name")
    osm_type = OSM_TYPE_NAMES.get(properties.get("osm_type"))
    osm_id = properties.get("osm_id")
    if not name or not osm_type or osm_id is None:
        return None
    longitude, latitude = feature["geometry"]["coordinates"]
    house = " ".join(
        part
        for part in (properties.get("housenumber"), properties.get("street"))
        if part
    )
    address = ", ".join(
        part
        for part in (house, properties.get("district"), properties.get("city"))
        if part
    )
    return build_result(
        name=name,
        address=address,
        latitude=latitude,
        longitude=longitude,
        category=category_of(properties.get("osm_key"), properties.get("osm_value")),
        osm_id=f"{osm_type}/{osm_id}",
    )


def nominatim_result(item):
    """None for a place that cannot be shown: no name, or coordinates that do not parse."""
    name = item.get("name")
    if not name:
        return None
    display_name = item.get("display_name", "")
    address = display_name.split(", ", 1)[1] if ", " in display_name else ""
    return build_result(
        name=name,
        address=address,
        latitude=item["lat"],
        longitude=item["lon"],
        category=category_of(item.get("category"), item.get("type")),
        osm_id=f"{item['osm_type']}/{item['osm_id']}",
    )


def build_result(**fields):
    """Coordinates come as text from Nominatim. A bad value drops the place, not the search."""
    try:
        fields["latitude"] = float(fields["latitude"])
        fields["longitude"] = float(fields["longitude"])
        result = PlaceSearchResultSpec(**fields)
    except (TypeError, ValueError, ValidationError):
        return None
    return result.model_copy(update={"address": result.address[:ADDRESS_MAX_LENGTH]})


FOOD = {"restaurant", "cafe", "fast_food", "bar", "pub", "food_court"}
HEALTH = {"hospital", "clinic", "doctors", "dentist", "pharmacy"}
TRANSPORT_AMENITY = {"bus_station", "ferry_terminal", "fuel", "parking"}
CULTURE_TOURISM = {"museum", "gallery", "artwork", "attraction"}
CULTURE_AMENITY = {"theatre", "cinema", "library", "arts_centre", "place_of_worship"}


def category_of(key, value):  # noqa: PLR0911
    """The first rule that matches wins. Everything else is `other`."""
    if key == "amenity":
        if value in FOOD:
            return "food"
        if value in HEALTH:
            return "health"
        if value in TRANSPORT_AMENITY:
            return "transport"
        if value in CULTURE_AMENITY:
            return "culture"
    if key in {"railway", "aeroway", "public_transport"}:
        return "transport"
    if key == "shop":
        return "shop"
    if (key == "tourism" and value in CULTURE_TOURISM) or key == "historic":
        return "culture"
    if key in {"leisure", "natural"} or (key == "tourism" and value == "viewpoint"):
        return "outdoors"
    if key == "office":
        return "work"
    if key == "amenity":
        return "service"
    return "other"
