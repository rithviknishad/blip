"""
Specs: what the API accepts and returns, and how that maps to a model.

Adapted from ohcnetwork/care (care/emr/resources/base.py), MIT License,
Copyright (c) 2026 Open Healthcare Network Foundation.

Each resource has four: `<X>BaseSpec`, `<X>CreateSpec`, `<X>UpdateSpec`, `<X>ReadSpec`.
"""

from uuid import UUID, uuid4

from django.db import models
from pydantic import BaseModel, ConfigDict, Field


class Spec(BaseModel):
    """Any request or response body. Unknown fields are errors, not ignored."""

    model_config = ConfigDict(
        extra="forbid",
        # Validation errors can reach a log, and the input can hold a position.
        hide_input_in_errors=True,
        # A response always has every field, so its schema says so.
        json_schema_serialization_defaults_required=True,
    )


class ResourceSpec(Spec):
    """A body that maps to a model."""

    __model__ = None

    @classmethod
    def plain_fields(cls):
        """Model fields that `serialize` and `de_serialize` copy. Links are not."""
        return [
            field
            for field in cls.__model__._meta.fields  # noqa: SLF001
            if field.name in cls.model_fields
            and not field.primary_key  # `id` is the external_id here
            and not isinstance(field, models.ForeignKey)
        ]

    @classmethod
    def perform_extra_serialization(cls, mapping, obj):
        mapping["id"] = obj.external_id

    @classmethod
    def serialize(cls, obj):
        """From a model to a spec."""
        mapping = {field.name: getattr(obj, field.name) for field in cls.plain_fields()}
        cls.perform_extra_serialization(mapping, obj)
        return cls.model_validate(mapping)

    def perform_extra_deserialization(self, is_update, obj):
        """
        Set links here. Runs on every update, so guard each link with
        `if "place" in self.model_fields_set`, or editing a title unsets the place.
        """

    def de_serialize(self, obj=None, **defaults):
        """
        From a spec to an unsaved model. `defaults` go to a new object only.

        A new object gets every field. An update sets only the fields that were sent, so
        null can clear one. Care skips values equal to the default, which loses that.
        `include` is used instead of `exclude_unset` because the latter also drops the
        unsent parts of nested values: {"type": "daily"} would be stored without `every`.
        """
        is_update = obj is not None
        if not is_update:
            obj = self.__model__(external_id=self.id, **defaults)
        dump = self.model_dump(
            mode="json", include=self.model_fields_set if is_update else None
        )
        for field in self.plain_fields():
            if field.name in dump:
                # to_python turns "2026-12-28" back into a date, as after a reload.
                setattr(obj, field.name, field.to_python(dump[field.name]))
        self.perform_extra_deserialization(is_update, obj)
        return obj


class CreateSpec(ResourceSpec):
    id: UUID = Field(
        default_factory=uuid4,
        description="Clients may choose it, which offline use needs.",
    )


def _without_defaults(schema):
    for field in schema.get("properties", {}).values():
        field.pop("default", None)


class UpdateSpec(ResourceSpec):
    """
    Every field is optional, and only sent fields change.

    `x: T | None = None` can be cleared by sending null. `x: T = None` cannot: Pydantic
    does not check defaults, so leaving it out is fine and sending null is an error.
    """

    model_config = ConfigDict(json_schema_extra=_without_defaults)


class ListSpec[T](Spec):
    count: int = Field(ge=0, description="How many there are in total.")
    results: list[T]
