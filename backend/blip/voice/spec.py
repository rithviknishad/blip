from datetime import datetime

from pydantic import Field

from blip.world.resources.base import Spec


class VoiceSessionReadSpec(Spec):
    provider: str = Field(description="Which frontend adapter to use.")
    token: str
    expires_at: datetime
    max_seconds: int
    options: dict


class SpeakSpec(Spec):
    text: str = Field(min_length=1, max_length=400)
