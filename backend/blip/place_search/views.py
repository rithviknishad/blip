import hashlib
import json
import re
from statistics import median_low

from django.conf import settings
from django.core.cache import cache
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from blip.place_search.providers import get_place_search_provider
from blip.place_search.spec import (
    MAX_NEARBY,
    NearbyKind,
    PlaceSearchReadSpec,
    PlacesNearbyReadSpec,
)
from blip.security.authorization import AuthorizationController
from blip.utils.exceptions import InvalidFieldError

NEAR = re.compile(r"-?\d+(\.\d)?,-?\d+(\.\d)?")
NEARBY = re.compile(r"-?\d+(\.\d{1,2})?,-?\d+(\.\d{1,2})?")
CACHE_SECONDS = 7 * 24 * 60 * 60
MAX_RESULTS = 8
MIN_QUERY = 2
MAX_QUERY = 200


class PlaceSearchView(APIView):
    @extend_schema(
        parameters=[
            OpenApiParameter("q", str, required=True),
            OpenApiParameter(
                "near",
                str,
                description="Centre of the map as `latitude,longitude`, one decimal "
                "each. For an agent's key that sends none, it is the middle of the places.",
            ),
        ],
        responses=PlaceSearchReadSpec,
    )
    def get(self, request):
        """Search public places. Call it on submit, never on each key press."""
        query = parse_query(request.query_params.get("q", ""))
        near = parse_near(request.query_params.get("near"))
        if near is None and request.user.agent_key:
            near = middle_of_places(request.user)
        provider_name = settings.BLIP_SEARCH_PROVIDER

        key = cache_key(query, near, provider_name)
        results = cache.get(key)
        if results is None:
            answer = get_place_search_provider().search(query, near)
            results = [
                place.model_dump(mode="json") for place in answer.results[:MAX_RESULTS]
            ]
            # An empty answer is cached only when every service answered. One outage
            # must not say "nothing found" for a week. Failures are never cached.
            if results or answer.complete:
                cache.set(key, results, timeout=CACHE_SECONDS)
        return Response(PlaceSearchReadSpec(results=results).model_dump(mode="json"))


class PlacesNearbyView(APIView):
    @extend_schema(
        parameters=[
            OpenApiParameter(
                "near",
                str,
                required=True,
                description="`latitude,longitude`, at most two decimals each (about 1 km).",
            ),
            OpenApiParameter(
                "kind", str, enum=[*NearbyKind], description="Left out, all of them."
            ),
        ],
        responses=PlacesNearbyReadSpec,
    )
    def get(self, request):
        """Nice public places around a point: the ones that may be a side mission."""
        raw = request.query_params.get("near")
        near = parse_near(raw, NEARBY, "Send a point, with two decimals.")
        if near is None:
            raise InvalidFieldError("Send a point, with two decimals.", loc=["near"])
        kinds = parse_kinds(request.query_params.get("kind"))
        key = cache_key(["nearby", *kinds], near, settings.BLIP_SEARCH_PROVIDER)
        results = cache.get(key)
        if results is None:
            answer = get_place_search_provider().nearby(near, kinds)
            results = [
                place.model_dump(mode="json") for place in answer.results[:MAX_NEARBY]
            ]
            # As above: half an answer is not kept for a week.
            if answer.complete:
                cache.set(key, results, timeout=CACHE_SECONDS)
        return Response(PlacesNearbyReadSpec(results=results).model_dump(mode="json"))


def parse_kinds(raw):
    if not raw:
        return tuple(NearbyKind)
    if raw not in list(NearbyKind):
        raise InvalidFieldError("There is no such kind.", loc=["kind"])
    return (NearbyKind(raw),)


def parse_query(raw):
    query = raw.strip()
    if not MIN_QUERY <= len(query) <= MAX_QUERY:
        raise InvalidFieldError("Type at least 2 letters.", loc=["q"])
    return query


def parse_near(raw, pattern=NEAR, hint="Send the centre of the map, with one decimal."):
    if raw is None:
        return None
    if not pattern.fullmatch(raw):
        raise InvalidFieldError(hint, loc=["near"])
    latitude, longitude = (float(part) for part in raw.split(","))
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):  # noqa: PLR2004
        raise InvalidFieldError(hint, loc=["near"])
    return latitude, longitude


def middle_of_places(user):
    """
    Where to look when an agent asks: it has no map to take the middle of, and it never
    sees a position. Rounded like `near`, to about 10 km.
    """
    places = AuthorizationController.call("get_places", user)
    spots = list(places.values_list("latitude", "longitude"))
    if not spots:
        return None
    return tuple(round(median_low(values), 1) for values in zip(*spots, strict=True))


def cache_key(query, near, provider_name):
    """A hash, so the cache keys never show what was searched for."""
    words = query.lower() if isinstance(query, str) else query
    text = json.dumps([words, near, provider_name])
    return "place-search:" + hashlib.sha256(text.encode()).hexdigest()
