from abc import ABC, abstractmethod

from blip.place_search.spec import PlaceSearchResultSpec


class PlaceSearchProvider(ABC):
    @abstractmethod
    def search(
        self, query: str, near: tuple[float, float] | None
    ) -> list[PlaceSearchResultSpec]:
        """
        Find public places called `query`. `near` is (latitude, longitude) of the
        centre of the map, or None. It is never the user's position.

        Raises `blip.utils.exceptions.ProviderUnavailableError` when no service answers.
        """
