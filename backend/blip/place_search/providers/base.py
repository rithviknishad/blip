from abc import ABC, abstractmethod
from typing import NamedTuple

from blip.place_search.spec import PlaceSearchResultSpec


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
