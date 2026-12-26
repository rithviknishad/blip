from blip.place_search.providers.base import PlaceSearchProvider, SearchAnswer
from blip.place_search.spec import NearbyKind, PlaceSearchResultSpec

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

# Invented too. They lie around whatever point is asked for: name, category, north, east.
NEARBY = {
    NearbyKind.park: ("Tamarind Park", "outdoors", 0.0031, 0.0012),
    NearbyKind.viewpoint: ("Breakwater viewpoint", "outdoors", -0.0024, -0.0046),
    NearbyKind.cafe: ("Paper Boat Cafe", "food", 0.0012, -0.0027),
    NearbyKind.museum: ("Museum of Knots", "culture", -0.0046, 0.0033),
    NearbyKind.market: ("Lantern market", "shop", 0.0052, -0.0038),
}


class FakePlaceSearchProvider(PlaceSearchProvider):
    """Needs no network. Returns the invented places whose name contains the query."""

    def search(self, query, near):
        needle = query.lower()
        found = [place for place in PLACES if needle in place.name.lower()]
        return SearchAnswer(results=found, complete=True)

    def nearby(self, near, kinds):
        latitude, longitude = near
        found = [
            PlaceSearchResultSpec(
                name=name,
                address="Sample town",
                latitude=min(90, round(latitude + north, 6)),
                longitude=min(180, round(longitude + east, 6)),
                category=category,
                osm_id=f"node/{2001 + number}",
            )
            for number, (kind, (name, category, north, east)) in enumerate(
                NEARBY.items()
            )
            if kind in kinds
        ]
        return SearchAnswer(results=found, complete=True)
