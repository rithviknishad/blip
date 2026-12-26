# 1D Place search API
Phase 1, wave 1, depends on: nothing
Goal: `GET place/search_external/` finds public places without telling anyone where the user is.

## Serves
None, supporting work.

## Read first
1. `docs/contracts/README.md`: "Errors" and "Place search"
2. `docs/adr/0010-places-and-search.md`
3. `backend/blip/place_search/spec.py` and `views.py` (the stub)
4. `backend/blip/ai/providers/__init__.py`, `base.py` and `fake.py` (copy this pattern)
5. `backend/blip/utils/exceptions.py`
6. `backend/blip/world/tests/test_place_api.py`, the first 45 lines
7. `backend/blip/world/resources/place/spec.py`, only `PlaceCategory`, `Latitude` and `Longitude`

## You own
`backend/blip/place_search/`

## Build
1. `providers/base.py`: `class PlaceSearchProvider(ABC)` with `search(self, query: str, near: tuple[float, float] | None) -> list[PlaceSearchResultSpec]`. It raises `ProviderUnavailableError` when no service answers.
2. `providers/__init__.py`: `ProviderRegistry("BLIP_SEARCH_PROVIDER", {...})` with `fake` and `osm`, and `get_place_search_provider()`.
3. `providers/fake.py`: `FakePlaceSearchProvider` returns the entries of a constant list `PLACES` whose name contains the query, ignoring case. Three invented places near latitude 9.97, longitude 76.24.
4. `providers/osm.py`: `OsmPlaceSearchProvider`. It asks Photon. If that returns nothing or fails, it asks Nominatim. If both fail, raise `ProviderUnavailableError`. If one answered with nothing, return `[]`.
   - Use `requests.get(url, params=..., headers={"User-Agent": "blip-map/1.0"}, timeout=5)`. A status other than 200, a `requests.RequestException` and an answer that is not JSON all count as a failure.
   - Photon: `https://photon.komoot.io/api/` with `q`, `limit=8`, `lang=en`. With `near`: also `lat`, `lon` and `bbox=west,south,east,north`, 0.5 degrees to each side. The answer is GeoJSON: `features[].properties` has `name`, `osm_type` (`N`, `W`, `R`), `osm_id`, `osm_key`, `osm_value`, `street`, `housenumber`, `district`, `city`; `geometry.coordinates` is `[longitude, latitude]`.
   - Nominatim: `https://nominatim.openstreetmap.org/search` with `q`, `format=jsonv2`, `limit=8`, `accept-language=en`. With `near`: also `viewbox=west,north,east,south` and `bounded=1`. The answer is a list with `name`, `display_name`, `osm_type` (`node`, `way`, `relation`), `osm_id`, `category`, `type`, `lat`, `lon` (text).
   - Nominatim allows 1 request a second: before asking, `cache.add("place-search:nominatim", 1, timeout=1)`. If that is False, `time.sleep(1)` once and go on.
   - Leave out results without a name. `osm_id` is `node/123`, `way/123` or `relation/123`. `address`: Photon joins house number and street, district and city with commas, without empty parts; Nominatim uses `display_name` without its first part. At most 200 characters.
   - Category, from key and value, first match wins: `amenity` in restaurant, cafe, fast_food, bar, pub, food_court is `food`; `amenity` in hospital, clinic, doctors, dentist, pharmacy is `health`; `amenity` in bus_station, ferry_terminal, fuel, parking is `transport`; key `railway`, `aeroway`, `public_transport` is `transport`; key `shop` is `shop`; `tourism` in museum, gallery, artwork, attraction is `culture`; `amenity` in theatre, cinema, library, arts_centre, place_of_worship is `culture`; key `historic` is `culture`; key `leisure`, `natural`, or `tourism` = viewpoint is `outdoors`; key `office` is `work`; other `amenity` is `service`; everything else is `other`.
5. `views.py`: remove `StubMixin`. Keep `extend_schema`. Read `q` (strip it; 2 to 200 characters, or else `InvalidFieldError("Type at least 2 letters.", loc=["q"])`) and `near` (`-?\d+(\.\d)?,-?\d+(\.\d)?`, within the valid range, or else `InvalidFieldError("Send the centre of the map, with one decimal.", loc=["near"])`).
6. Cache answers for 7 days, also empty ones, never failures. The key is `place-search:` and the SHA-256 of the lower-case query, `near` and the provider's name, so no query can be read from the cache keys.
7. Log nothing about the query or `near`.

## Acceptance
- [ ] Tests never use the network: patch `requests.get`
- [ ] A test for each: results in the shape of `PlaceSearchReadSpec`; the exact parameters sent to both services, with and without `near`; Photon empty then Nominatim; Photon fails then Nominatim; both fail gives 503 `provider_unavailable`; one empty and one failed gives an empty list; every category rule above; a result without a name; the second equal search sends no request; `q` too short; `near` with two decimals gives 400; signed out gives 401
- [ ] With `assertNoLogs` around a search and around a failure

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=backend/blip/place_search` | exit 0 |
| `make contracts && git diff --exit-code docs/contracts` | exit 0 |
| `make check` | exit 0 |

## Out of scope
Search while typing, choosing a result, saving a place, Google, a real request to either service.

## Evidence
`docs/evidence/phase-1/1d.md`
