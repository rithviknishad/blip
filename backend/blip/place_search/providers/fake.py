from blip.place_search.providers.base import PlaceSearchProvider, SearchAnswer
from blip.place_search.spec import PlaceSearchResultSpec

# Invented places near 9.97, 76.24. They are not real businesses.
PLACES = [
    PlaceSearchResultSpec(
        name="Lantern Noodle House",
        address="Market road, Sample town",
        latitude=9.9712,
        longitude=76.2408,
        category="food",
        osm_id="node/1001",
    ),
    PlaceSearchResultSpec(
        name="Lantern Lending Library",
        address="Library lane, Sample town",
        latitude=9.9698,
        longitude=76.2431,
        category="culture",
        osm_id="way/1002",
    ),
    PlaceSearchResultSpec(
        name="Harbour Pharmacy",
        address="Quay street, Sample town",
        latitude=9.9745,
        longitude=76.2389,
        category="health",
        osm_id="node/1003",
    ),
]


class FakePlaceSearchProvider(PlaceSearchProvider):
    """Needs no network. Returns the invented places whose name contains the query."""

    def search(self, query, near):
        needle = query.lower()
        found = [place for place in PLACES if needle in place.name.lower()]
        return SearchAnswer(results=found, complete=True)
