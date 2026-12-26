"""OpenAPI from the specs, so that no viewset has to describe itself twice."""

from inspect import getdoc

from drf_spectacular.drainage import set_override
from drf_spectacular.extensions import OpenApiSerializerExtension
from drf_spectacular.openapi import AutoSchema
from drf_spectacular.plumbing import ResolvedComponent
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter
from pydantic.json_schema import GenerateJsonSchema

from blip.world.api.viewsets.command import CommandMixin
from blip.world.resources.base import ListSpec, Spec
from blip.world.resources.types import CommandSource

COMPONENT = "#/components/schemas/{model}"

COMMAND_HEADERS = [
    OpenApiParameter(
        "Blip-Command-Id",
        OpenApiTypes.UUID,
        OpenApiParameter.HEADER,
        required=True,
        description="Sending it again returns the first response and changes nothing.",
    ),
    OpenApiParameter(
        "Blip-Batch-Id",
        OpenApiTypes.UUID,
        OpenApiParameter.HEADER,
        description="Groups the commands from one sentence, for one undo.",
    ),
    OpenApiParameter(
        "Blip-Source",
        OpenApiTypes.STR,
        OpenApiParameter.HEADER,
        enum=[*CommandSource],
        default="form",
    ),
    OpenApiParameter(
        "Blip-Occurred-At",
        OpenApiTypes.DATETIME,
        OpenApiParameter.HEADER,
        description="When it happened on the device. Default now.",
    ),
]

ERROR_RESPONSE = {
    "description": "Every error, whatever its status.",
    "content": {
        "application/json": {
            "schema": {
                "type": "object",
                "required": ["errors"],
                "properties": {
                    "errors": {
                        "type": "array",
                        "items": {"$ref": "#/components/schemas/ErrorSpec"},
                    }
                },
            }
        }
    },
}
ERROR_SPEC = {
    "type": "object",
    "required": ["type", "msg"],
    "properties": {
        "type": {
            "type": "string",
            "enum": [
                "validation_error",
                "object_not_found",
                "permission_denied",
                "not_authenticated",
                "cycle",
                "already_undone",
                "area_limit",
                "spending_limit",
                "provider_unavailable",
                "rate_limited",
                "not_implemented",
            ],
        },
        "msg": {"type": "string", "description": "One plain sentence."},
        "loc": {
            "type": "array",
            "items": {"anyOf": [{"type": "string"}, {"type": "integer"}]},
            "description": "Which field. Present only for field errors.",
        },
    },
}


class WithoutTitles(GenerateJsonSchema):
    """Pydantic titles each field after itself: `window_start` is "Window Start"."""

    def field_title_should_be_set(self, schema):
        return False


class SpecExtension(OpenApiSerializerExtension):
    """
    Replaces drf-spectacular's own Pydantic support, which describes a request as if it
    were a response: every field with a default would look required.
    """

    target_class = Spec
    match_subclasses = True
    priority = 1

    def get_name(self, auto_schema, direction):
        # A spec can be a component of its own and part of another. Both are the same.
        set_override(self.target, "suppress_collision_warning", value=True)
        return self.target.__name__

    def map_serializer(self, auto_schema, direction):
        read = self.schema_for("serialization")
        if direction == "response":
            self.register(auto_schema, read.pop("$defs", {}))
            return read

        # A nested spec can also differ between a request and a response. Then the
        # request gets its own component.
        write, read_parts = self.schema_for("validation"), read.get("$defs", {})
        parts = write.pop("$defs", {})
        renamed = {
            COMPONENT.format(model=name): COMPONENT.format(model=f"{name}Request")
            for name, part in parts.items()
            if part != read_parts.get(name)
        }
        self.register(
            auto_schema,
            {
                renamed.get(COMPONENT.format(model=name), name).rsplit("/", 1)[-1]: (
                    replace_refs(part, renamed)
                )
                for name, part in parts.items()
            },
        )
        return replace_refs(write, renamed)

    def schema_for(self, mode):
        schema = self.target.model_json_schema(
            ref_template=COMPONENT, schema_generator=WithoutTitles, mode=mode
        )
        for part in (schema, *schema.get("$defs", {}).values()):
            part.pop("title", None)
        return schema

    def register(self, auto_schema, parts):
        for name, schema in parts.items():
            auto_schema.registry.register_on_missing(
                ResolvedComponent(
                    name=name,
                    type=ResolvedComponent.SCHEMA,
                    object=name,
                    schema=schema,
                )
            )


def replace_refs(node, renamed):
    if isinstance(node, dict):
        return {key: replace_refs(value, renamed) for key, value in node.items()}
    if isinstance(node, list):
        return [replace_refs(value, renamed) for value in node]
    return renamed.get(node, node) if isinstance(node, str) else node


class BlipAutoSchema(AutoSchema):
    """
    Knows the five standard actions of our viewsets. Other actions need
    `@extend_schema(request=..., responses=...)`.
    """

    def get_operation_id(self):
        """`place_list` and `mission_set_days`, or the path for a plain view."""
        if hasattr(self.view, "action"):
            return f"{self.view.basename}_{self.view.action}"
        name = "_".join(self._tokenize_path())
        return f"{name}_update" if self.method == "PATCH" else name

    def get_description(self):
        """What the action says about itself. A class describes our code, not a route."""
        name = getattr(self.view, "action", None) or self.method.lower()
        return getdoc(getattr(self.view, name)) or ""

    def get_request_serializer(self):
        action = getattr(self.view, "action", None)
        if action == "create":
            return self.view.pydantic_model
        if action == "partial_update":
            return self.view.pydantic_update_model
        return None

    def get_response_serializers(self):
        action = getattr(self.view, "action", None)
        if action == "destroy":
            return {204: None}
        read = getattr(self.view, "pydantic_read_model", None)
        return {200: list_spec(read) if action == "list" else read}

    def _is_list_view(self, serializer=None):
        return False  # `list_spec` already describes the page around the results

    def get_override_parameters(self):
        if isinstance(self.view, CommandMixin) and self.method != "GET":
            return COMMAND_HEADERS
        if getattr(self.view, "action", None) == "list":
            return [
                OpenApiParameter(
                    "limit", {"type": "integer", "maximum": 500, "default": 100}
                ),
                OpenApiParameter("offset", {"type": "integer", "default": 0}),
            ]
        return []

    def get_operation(self, *args, **kwargs):
        operation = super().get_operation(*args, **kwargs)
        if operation:
            self.registry.register_on_missing(
                ResolvedComponent(
                    name="ErrorSpec",
                    type=ResolvedComponent.SCHEMA,
                    object="ErrorSpec",
                    schema=ERROR_SPEC,
                )
            )
            operation["responses"]["default"] = ERROR_RESPONSE
        return operation


def list_spec(read_model):
    """`PlaceReadSpec` becomes `PlaceListSpec`, with `count` and `results`."""
    name = read_model.__name__.replace("ReadSpec", "ListSpec")
    return type(name, (ListSpec[read_model],), {"__module__": __name__})
