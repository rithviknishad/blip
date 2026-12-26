from abc import ABC, abstractmethod
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import datetime

from blip.utils.providers import Usage


@dataclass(frozen=True, kw_only=True)
class SttSession:
    """
    Lets the browser talk to the provider directly for a short time. `options` is what
    the matching frontend adapter needs. It goes to the browser, so it holds no secret.
    """

    token: str = field(repr=False)
    expires_at: datetime
    max_seconds: int
    options: dict
    usage: Usage


@dataclass(frozen=True, kw_only=True)
class Speech:
    audio: Iterator[bytes]
    content_type: str
    usage: Usage


class SpeechToTextProvider(ABC):
    @abstractmethod
    def create_session(self, words: list[str]) -> SttSession:
        """
        `words` are names the user is likely to say, such as saved places.

        Raises `ProviderUnavailableError` when the provider gives no token.
        """


class TextToSpeechProvider(ABC):
    @abstractmethod
    def speak(self, text: str) -> Speech:
        """
        Raises `ProviderUnavailableError` before returning, not while `audio` is read: by then
        the response has started and its status cannot change.
        """
