from abc import ABC, abstractmethod
from typing import NamedTuple

from blip.place_search.spec import NearbyKind, PlaceSearchResultSpec


class SearchAnswer(NamedTuple):
    results: list[PlaceSearchResultSpec]
    # True when every service that was asked answered, so an empty list is a real answer.
    complete: bool


class PlaceSearchProvider(ABC):
    @abstractmethod
    def search(self, query: str, near: tuple[float, float] | None) -> SearchAnswer:
        """
        Find public places called `query`. `near` is (latitude, longitude) of the
        centre of the map, or None. It is never the user's position.

        Raises `blip.utils.exceptions.ProviderUnavailableError` when no service answers.
        """

    @abstractmethod
    def nearby(
        self, near: tuple[float, float], kinds: tuple[NearbyKind, ...]
    ) -> SearchAnswer:
        """
        Named public places of these kinds within walking distance, a good mix of them
        first. `near` is (latitude, longitude), rounded to about 1 km. Never log it.

        Raises `blip.utils.exceptions.ProviderUnavailableError` when no service answers.
        """
