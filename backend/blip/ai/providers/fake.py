from blip.ai.providers.base import TextProvider, TextResult
from blip.utils.providers import Usage


class FakeTextProvider(TextProvider):
    """Needs no key or network. The same schema always gives the same small answer."""

    def complete(self, system, messages, schema, *, think):
        data = smallest_value(schema, schema.get("$defs", {}))
        words = [system, *(message.content for message in messages)]
        usage = Usage(
            provider="fake",
            model="fake-text",
            input_units=sum(len(text.split()) for text in words),
            output_units=len(str(data).split()),
        )
        return TextResult(data=data, usage=usage)


def smallest_value(schema, definitions):  # noqa: PLR0911
    """The smallest value that fits a JSON Schema: empty lists, nulls, first choices."""
    if "$ref" in schema:
        name = schema["$ref"].rsplit("/", 1)[-1]
        return smallest_value(definitions[name], definitions)
    if "const" in schema:
        return schema["const"]
    if "enum" in schema:
        return schema["enum"][0]
    choices = schema.get("anyOf") or schema.get("oneOf")
    if choices:
        if {"type": "null"} in choices:
            return None
        return smallest_value(choices[0], definitions)
    match schema.get("type"):
        case "object":
            required = schema.get("required", [])
            return {
                name: smallest_value(schema["properties"][name], definitions)
                for name in required
            }
        case "array":
            item = schema.get("items", {})
            return [
                smallest_value(item, definitions)
                for _ in range(schema.get("minItems", 0))
            ]
        case "string":
            if schema.get("format") == "uuid":
                return "00000000-0000-4000-8000-000000000000"
            return "fake".ljust(schema.get("minLength", 0), ".")
        case "integer" | "number":
            return schema.get("minimum", 0)
        case "boolean":
            return False
    return None
