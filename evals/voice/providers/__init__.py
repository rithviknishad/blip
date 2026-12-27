"""
What a voice service must do for this evaluation. Only this folder may name a vendor
(rule 15). `--provider` picks one: `fake` needs no key, `live` asks the services of the app.
"""

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from decimal import Decimal
from importlib import import_module

RATE = 16_000  # samples a second, 16 bits, one channel
SECOND = RATE * 2  # bytes

# The names of the settings that the app picks its providers by, and the module here.
PROVIDERS = {
    "fake": ("fake", {"BLIP_STT_PROVIDER": "fake", "BLIP_TEXT_PROVIDER": "fake"}),
    "live": ("elevenlabs", {"BLIP_STT_PROVIDER": "elevenlabs", "BLIP_TEXT_PROVIDER": "claude"}),
}


@dataclass(frozen=True)
class Sound:
    pcm: bytes = field(repr=False)
    end: float  # seconds until the last word was said
    said: str  # what is said in it. Only the fake may look


@dataclass
class Heard:
    # (text, seconds after the last word), as the app gets them: one for each finished sentence
    sentences: list = field(default_factory=list)
    seconds: float = 0  # of the session, which is what is billed
    cost: Decimal = Decimal(0)
    problem: str = ""  # a kind of error. Never its text, which can hold the token


class Voice(ABC):
    @abstractmethod
    def hear(self, session: dict, sound: Sound) -> Heard:
        """Plays the sound to the listening service, with an answer of `voice/session/`."""

    @abstractmethod
    def say(self, text: str, language: str, take: int) -> tuple[bytes, Decimal]:
        """The sentence as sound (see RATE), in one of two voices (take 0 or 1), and its cost."""


def get_voice(name) -> Voice:
    return import_module(f"providers.{PROVIDERS[name][0]}").Voice()


def settings_for(name) -> dict:
    return PROVIDERS[name][1]
