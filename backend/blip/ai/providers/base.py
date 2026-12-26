from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Literal

from blip.utils.providers import Usage


@dataclass(frozen=True)
class Message:
    role: Literal["user", "assistant"]
    content: str


@dataclass(frozen=True)
class TextResult:
    data: dict
    usage: Usage


class TextProvider(ABC):
    @abstractmethod
    def complete(
        self, system: str, messages: list[Message], schema: dict, *, think: bool
    ) -> TextResult:
        """
        Answer `messages` with one JSON object that fits the JSON Schema `schema`.
        `think` lets the model reason first: slower, and better at requests with several
        steps. S5 measured both.

        Raises `blip.utils.exceptions.ProviderUnavailableError` when no answer comes. The
        caller still validates `data`, because a provider's promise is not a check.
        """
