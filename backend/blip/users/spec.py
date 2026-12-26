from functools import cache
from typing import Annotated
from uuid import UUID
from zoneinfo import available_timezones

from pydantic import AfterValidator, Field

from blip.users.models import User
from blip.world.resources.base import ResourceSpec, Spec, UpdateSpec

known_timezones = cache(available_timezones)


def _known_timezone(value):
    if value not in known_timezones():
        raise ValueError("Use a timezone name such as Europe/Lisbon.")
    return value


Timezone = Annotated[str, AfterValidator(_known_timezone)]


class UserReadSpec(ResourceSpec):
    __model__ = User

    id: UUID
    username: str
    timezone: str


class UserUpdateSpec(UpdateSpec):
    __model__ = User

    timezone: Timezone = None


class LoginSpec(Spec):
    username: str = Field(min_length=1)
    password: str = Field(min_length=1)


class RefreshSpec(Spec):
    refresh: str = Field(min_length=1)


class TokenPairSpec(Spec):
    access: str
    refresh: str
