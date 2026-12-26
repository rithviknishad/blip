from blip.place_search.providers.base import PlaceSearchProvider
from blip.utils.providers import ProviderRegistry

place_search_providers = ProviderRegistry(
    "BLIP_SEARCH_PROVIDER",
    {
        "fake": "blip.place_search.providers.fake.FakePlaceSearchProvider",
        "osm": "blip.place_search.providers.osm.OsmPlaceSearchProvider",
    },
)


def get_place_search_provider() -> PlaceSearchProvider:
    return place_search_providers.get()
