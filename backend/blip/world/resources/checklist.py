"""A list of things to bring or to look after, on a mission or a chapter (ADR 0029)."""

from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, Field, StringConstraints

from blip.utils.exceptions import InvalidFieldError
from blip.world.resources.base import Spec
from blip.world.resources.types import LocalDate

MAX_ITEMS = 100
ItemText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]


class ChecklistItemWrite(Spec):
    id: UUID
    text: ItemText


class ChecklistItem(ChecklistItemWrite):
    ticked_for: LocalDate | None = Field(
        default=None,
        description="The date that it was ticked for. On a repeating mission, it counts "
        "only for that `occurrence_date`.",
    )


def _once_each(items):
    if len({item.id for item in items}) != len(items):
        raise ValueError("Send each item once.")
    return items


Checklist = list[ChecklistItem]
ChecklistWrite = Annotated[
    list[ChecklistItemWrite],
    AfterValidator(_once_each),
    Field(
        max_length=MAX_ITEMS,
        description="Replaces the list. An item whose `id` was there keeps its tick.",
    ),
]


class TickSpec(Spec):
    """Touches only these items, so two devices don't undo each other's ticks."""

    items: Annotated[list[UUID], Field(min_length=1, max_length=MAX_ITEMS)]
    ticked_for: LocalDate | None


class ChecklistWriteMixin:
    """For the specs that create and update something with a checklist."""

    def de_serialize(self, obj=None, **defaults):
        stored = obj.checklist if obj is not None else []
        obj = super().de_serialize(obj, **defaults)
        ticks = {item["id"]: item["ticked_for"] for item in stored}
        obj.checklist = [
            {
                "id": item["id"],
                "text": item["text"],
                "ticked_for": ticks.get(item["id"]),
            }
            for item in obj.checklist
        ]
        return obj


def tick(instance, spec):
    """Sets or clears the tick of the items in `spec`. The caller saves `instance`."""
    wanted = {str(item) for item in spec.items}
    if not wanted <= {item["id"] for item in instance.checklist}:
        raise InvalidFieldError("There is no such item.", loc=["items"])
    day = spec.ticked_for and spec.ticked_for.isoformat()
    instance.checklist = [
        item | {"ticked_for": day} if item["id"] in wanted else item
        for item in instance.checklist
    ]


def checklist_before(old, new, current):
    """
    `current` without what one event did: it had `old` and left `new`. Items and ticks
    that somebody changed later stay as they are.
    """
    old, new, current = (
        {item["id"]: item for item in items} for items in (old, new, current)
    )
    items = []
    for name in [*old, *(name for name in current if name not in old)]:
        if name not in old:
            if name not in new:  # added after the event
                items.append(current[name])
            continue
        if name in new and name not in current:  # taken off after the event
            continue
        item = dict(current.get(name, old[name]))
        for field in ("text", "ticked_for"):
            if name in new and old[name][field] != new[name][field]:
                item[field] = old[name][field]
        items.append(item)
    return items
