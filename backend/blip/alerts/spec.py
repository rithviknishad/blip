from datetime import datetime, time
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, Field, StringConstraints, TypeAdapter

from blip.alerts import push
from blip.alerts.models import AlertSettings, Subscription
from blip.world.resources.base import ResourceSpec, Spec, UpdateSpec
from blip.world.resources.types import LOCAL_MINUTE, Instant, LocalDate, LocalTime

MAX_ALERTS = 60
POINT_BYTES = 65
SECRET_BYTES = 16


def _real_minute(text):
    datetime.fromisoformat(text)  # the pattern alone lets the 31st of June through
    return text


LocalMinute = Annotated[
    str, StringConstraints(pattern=LOCAL_MINUTE), AfterValidator(_real_minute)
]


class AlertSpec(Spec):
    mission_id: UUID
    occurrence_date: LocalDate
    kind: Literal["starts", "opens", "overdue"] = Field(
        description="A main mission starts, a mission that waited opens for a short "
        "time, or a main mission is overdue from now on."
    )
    at: Instant = Field(description="When to send it.")
    about: LocalMinute = Field(
        description="On the user's clock: when it starts, when it closes again, or when "
        "it was due.",
        examples=["2026-12-28T06:40"],
    )

    @property
    def key(self):
        return (self.mission_id, self.kind, self.about[:10])


def _once_a_day(alerts):
    if len({alert.key for alert in alerts}) != len(alerts):
        raise ValueError("Send one alert for each mission and kind on a day.")
    return alerts


Plan = TypeAdapter(
    Annotated[
        list[AlertSpec], Field(max_length=MAX_ALERTS), AfterValidator(_once_a_day)
    ]
)

MinutesBefore = Literal[5, 15, 30]


class AlertSettingsUpdateSpec(UpdateSpec):
    __model__ = AlertSettings

    minutes_before: MinutesBefore = None
    # Never used, like None above, but None is no time that a schema could show.
    quiet_from: LocalTime = time.min
    quiet_to: LocalTime = time.min


class AlertSettingsReadSpec(Spec):
    minutes_before: MinutesBefore = Field(
        description="How long before a main mission starts."
    )
    quiet_from: LocalTime = Field(
        description="From here to `quiet_to` only a mission that starts then is told. "
        "The same time twice means never quiet."
    )
    quiet_to: LocalTime
    devices: int = Field(ge=0, description="How many browsers show alerts.")
    public_key: str = Field(description="What a browser needs to subscribe.")


def _push_service(endpoint):
    if not push.is_push_service(endpoint):
        raise ValueError("This is not the address of a push service that Blip knows.")
    return endpoint


def _browser_key(text):
    if len(push.decode(text)) != POINT_BYTES:
        raise ValueError("This is not the key of a browser.")
    push.read_point(text)
    return text


def _secret(text):
    if len(push.decode(text)) != SECRET_BYTES:
        raise ValueError("This is not the secret of a browser.")
    return text


Base64Url = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]+=*$")]


class SubscriptionKeys(Spec):
    p256dh: Annotated[Base64Url, Field(max_length=100), AfterValidator(_browser_key)]
    auth: Annotated[Base64Url, Field(max_length=30), AfterValidator(_secret)]


class SubscriptionCreateSpec(Spec):
    """Word for word what `PushSubscription.toJSON()` gives in the browser."""

    endpoint: Annotated[str, Field(max_length=1000), AfterValidator(_push_service)]
    keys: SubscriptionKeys
    expirationTime: float | None = None  # noqa: N815 (the browser's own name)


class SubscriptionReadSpec(ResourceSpec):
    """Without the address: whoever has it can send something there."""

    __model__ = Subscription

    id: UUID
    created_date: datetime


class AlertTestSpec(Spec):
    mission_id: UUID | None = Field(
        default=None, description="The mission that a tap on the test opens."
    )
