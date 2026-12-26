import time
from itertools import chain, zip_longest

import requests
from django.core.cache import cache
from pydantic import ValidationError

from blip.place_search.providers.base import PlaceSearchProvider, SearchAnswer
from blip.place_search.spec import NearbyKind, PlaceSearchResultSpec
from blip.utils.exceptions import ProviderUnavailableError
from blip.world.resources.place.spec import PlaceCategory

PHOTON_URL = "https://photon.komoot.io/api/"
PHOTON_REVERSE_URL = "https://photon.komoot.io/reverse"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
HEADERS = {"User-Agent": "blip-map/1.0"}
TIMEOUT_SECONDS = 5
LIMIT = 8
BOX_DEGREES = 0.5  # Each side of the centre of the map
ADDRESS_MAX_LENGTH = 200
NOMINATIM_KEY = "place-search:nominatim"
PHOTON_KEY = "place-search:photon"
TURN_TRIES = 25
TURN_WAIT_SECONDS = 0.2
NEARBY_KM = 2.5  # An hour on foot, and the point is rounded to about 1 km
NEARBY_LIMIT = 50  # The most that Photon gives
OSM_TYPE_NAMES = {"N": "node", "W": "way", "R": "relation"}


class ServiceFailedError(Exception):
    """One service did not answer usefully. Internal: the caller decides what it means."""


class OsmPlaceSearchProvider(PlaceSearchProvider):
    """
    Asks Photon first, then Nominatim. Sends the query and the map centre, nothing else.
    `nearby` sends a point that is rounded to about 1 km, and the kinds of places.
    """

    def search(self, query, near):
        try:
            photon = self._photon(query, near)
        except ServiceFailedError:
            photon = None
        if photon:
            return SearchAnswer(results=photon, complete=True)

        try:
            nominatim = self._nominatim(query, near)
        except ServiceFailedError:
            if photon is None:  # Both failed
                raise ProviderUnavailableError from None
            return SearchAnswer(results=[], complete=False)  # Photon was empty
        # Both answered when Photon did not fail. Photon's empty answer still counts.
        return SearchAnswer(results=nominatim, complete=photon is not None)

    def _photon(self, query, near):
        params = {"q": query, "limit": LIMIT, "lang": "en"}
        if near:
            lat, lon = near
            west, south, east, north = box(lat, lon)
            params |= {"lat": lat, "lon": lon, "bbox": f"{west},{south},{east},{north}"}
        return [
            result
            for feature in self._features(self._get(PHOTON_URL, params))
            if (result := photon_result(feature)) is not None
        ]

    def _nominatim(self, query, near):
        params = {
            "q": query,
            "format": "jsonv2",
            "limit": LIMIT,
            "accept-language": "en",
        }
        if near:
            lat, lon = near
            west, south, east, north = box(lat, lon)
            params |= {"viewbox": f"{west},{north},{east},{south}", "bounded": 1}
        wait_for_nominatim_turn()
        data = self._get(NOMINATIM_URL, params)
        if not isinstance(data, list):
            raise ServiceFailedError
        return [
            result for item in data if (result := nominatim_result(item)) is not None
        ]

    def nearby(self, near, kinds):
        """
        Photon again, which also filters by tag. It answers with the closest ones, and a
        city has more cafes than anything else, so they are asked for by themselves.
        """
        cafes = [kind for kind in kinds if kind is NearbyKind.cafe]
        others = [kind for kind in kinds if kind is not NearbyKind.cafe]
        found, failed = {}, 0
        groups = [group for group in (others, cafes) if group]
        for group in groups:
            try:
                for kind, place in self._photon_nearby(near, group):
                    found.setdefault(kind, []).append(place)
            except ServiceFailedError:
                failed += 1
        if failed == len(groups):
            raise ProviderUnavailableError
        # The closest of each kind, then the second closest of each, and so on.
        turns = zip_longest(*(found.get(kind, []) for kind in kinds))
        mixed = [place for place in chain.from_iterable(turns) if place]
        return SearchAnswer(results=without_twins(mixed), complete=not failed)

    def _photon_nearby(self, near, kinds):
        lat, lon = near
        tags = {tag: kind for kind in kinds for tag in NEARBY_TAGS[kind]}
        params = {
            "lat": lat,
            "lon": lon,
            "radius": NEARBY_KM,
            "limit": NEARBY_LIMIT,
            "lang": "en",
            "osm_tag": list(tags),
        }
        wait_for_turn(PHOTON_KEY)
        for feature in self._features(self._get(PHOTON_REVERSE_URL, params)):
            place = photon_result(feature)
            if place is None:
                continue
            properties = feature["properties"]
            tag = f"{properties.get('osm_key')}:{properties.get('osm_value')}"
            kind = tags.get(tag)
            if kind is not None:
                category = NEARBY_CATEGORY[kind]
                yield kind, place.model_copy(update={"category": category})

    def _features(self, data):
        if not isinstance(data, dict) or not isinstance(data.get("features"), list):
            raise ServiceFailedError
        return data["features"]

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


def box(lat, lon):
    """West, south, east, north around the centre. Stays on the map."""
    return (
        clamp(round(lon - BOX_DEGREES, 6), -180.0, 180.0),
        clamp(round(lat - BOX_DEGREES, 6), -90.0, 90.0),
        clamp(round(lon + BOX_DEGREES, 6), -180.0, 180.0),
        clamp(round(lat + BOX_DEGREES, 6), -90.0, 90.0),
    )


def clamp(value, low, high):
    return min(max(value, low), high)


def clean_text(value):
    """Drops broken characters, such as a lone surrogate. Anything not text is empty."""
    if not isinstance(value, str):
        return ""
    return value.encode("utf-8", "ignore").decode()


def join_parts(parts, separator):
    cleaned = (clean_text(part).strip() for part in parts)
    return separator.join(part for part in cleaned if part)


def wait_for_nominatim_turn():
    """Nominatim allows one request a second. Wait once if another one just went."""
    if not cache.add(NOMINATIM_KEY, 1, timeout=1):
        time.sleep(1)


def wait_for_turn(key):
    """One request a second to a server, counted over all processes of this one."""
    for _ in range(TURN_TRIES):
        if cache.add(key, 1, timeout=1):
            return
        time.sleep(TURN_WAIT_SECONDS)
    raise ServiceFailedError


def without_twins(places):
    """A park is often there twice, as a point and as an area. The first one stays."""
    names = {}
    for place in places:
        names.setdefault(place.name.casefold(), place)
    return list(names.values())


def photon_result(feature):
    """None for a place that cannot be shown. A bad part drops only this place."""
    try:
        properties = feature["properties"]
        longitude, latitude = feature["geometry"]["coordinates"]
        name = clean_text(properties.get("name")).strip()
        osm_type = OSM_TYPE_NAMES.get(properties.get("osm_type"))
        osm_id = properties.get("osm_id")
        house = join_parts(
            [properties.get("housenumber"), properties.get("street")], " "
        )
        address = join_parts(
            [house, properties.get("district"), properties.get("city")], ", "
        )
        category = category_of(properties.get("osm_key"), properties.get("osm_value"))
    except (AttributeError, KeyError, TypeError, ValueError):
        return None
    if not name or not osm_type or osm_id is None:
        return None
    return build_result(
        name=name,
        address=address,
        latitude=latitude,
        longitude=longitude,
        category=category,
        osm_id=f"{osm_type}/{osm_id}",
    )


def nominatim_result(item):
    """None for a place that cannot be shown. A bad part drops only this place."""
    try:
        name = clean_text(item.get("name")).strip()
        display_name = clean_text(item.get("display_name"))
        category = category_of(item.get("category"), item.get("type"))
        osm_type, osm_id = item["osm_type"], item["osm_id"]
        latitude, longitude = item["lat"], item["lon"]
    except (AttributeError, KeyError, TypeError, ValueError):
        return None
    if not name:
        return None
    address = display_name.split(", ", 1)[1] if ", " in display_name else ""
    return build_result(
        name=name,
        address=address,
        latitude=latitude,
        longitude=longitude,
        category=category,
        osm_id=f"{osm_type}/{osm_id}",
    )


def build_result(*, name, address, latitude, longitude, category, osm_id):
    """Coordinates come as text from Nominatim. A bad value drops the place, not the search."""
    try:
        return PlaceSearchResultSpec(
            name=name,
            address=address[:ADDRESS_MAX_LENGTH],
            latitude=float(latitude),
            longitude=float(longitude),
            category=category,
            osm_id=str(osm_id),
        )
    except (TypeError, ValueError, ValidationError):
        return None


NEARBY_TAGS = {
    NearbyKind.park: ("leisure:park", "leisure:garden"),
    NearbyKind.viewpoint: ("tourism:viewpoint",),
    NearbyKind.cafe: ("amenity:cafe",),
    NearbyKind.museum: ("tourism:museum", "tourism:gallery"),
    NearbyKind.market: ("amenity:marketplace",),
}
NEARBY_CATEGORY = {
    NearbyKind.park: PlaceCategory.outdoors,
    NearbyKind.viewpoint: PlaceCategory.outdoors,
    NearbyKind.cafe: PlaceCategory.food,
    NearbyKind.museum: PlaceCategory.culture,
    NearbyKind.market: PlaceCategory.shop,
}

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
