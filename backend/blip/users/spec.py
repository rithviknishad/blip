from datetime import datetime
from functools import cache
from typing import Annotated
from uuid import UUID
from zoneinfo import available_timezones

from pydantic import AfterValidator, Field, StringConstraints

from blip.users.models import AccessToken, User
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


class AccessTokenCreateSpec(Spec):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)
    ] = Field(description="Which agent it is for.")
    read_only: bool = Field(
        default=False, description="It may look, and change nothing."
    )


class AccessTokenReadSpec(ResourceSpec):
    """`digest` is left out on purpose."""

    __model__ = AccessToken

    id: UUID
    name: str
    prefix: str = Field(description="The visible start of the key.")
    read_only: bool
    last_used_at: datetime | None
    created_date: datetime


class AccessTokenCreatedSpec(AccessTokenReadSpec):
    token: str = Field(description="The key itself. It is told only this once.")
