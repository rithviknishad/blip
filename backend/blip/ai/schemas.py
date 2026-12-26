"""
The JSON Schemas that the providers are asked to fit. The command schema comes from the
frozen `commands.schema.json`, next to this file.
"""

import json
from pathlib import Path

from blip.ai.spec import AIBriefReadSpec, AISuggestReadSpec

_COMMANDS = json.loads(
    (Path(__file__).parent / "commands.schema.json").read_text(encoding="utf-8")
)


def _nullable(schema):
    return {"anyOf": [schema, {"type": "null"}]}


COMMAND_SCHEMA = {
    "type": "object",
    "properties": {
        "commands": {"type": "array", "items": {"oneOf": _COMMANDS["oneOf"]}},
        "reply": {"type": "string"},
        "question": _nullable({"type": "string"}),
        "options": {"type": "array", "items": {"type": "string"}},
        "mission_id": _nullable({"type": "string", "format": "uuid"}),
    },
    "required": ["commands", "reply", "question", "options", "mission_id"],
    "additionalProperties": False,
    "$defs": _COMMANDS["$defs"],
}

BRIEF_SCHEMA = AIBriefReadSpec.model_json_schema()
SUGGEST_SCHEMA = AISuggestReadSpec.model_json_schema()
