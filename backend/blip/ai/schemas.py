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


# Read by the model, like the descriptions of the commands. Not required, so that an answer
# without it still counts.
FREE_MINUTES = (
    "Set it only when they say that they have time to spare now, or ask for something "
    "nice to do nearby, in any language: the minutes they named, such as 60 for an hour, "
    "or 0 when they named none. The app then looks for nice places by itself and says what "
    "it found. So never ask what they would like, and never say in `reply` that there are "
    "places or ideas: name one open mission that fits, or say what comes next and when. "
    "Null for everything else, such as how long a mission takes, or a day off."
)

COMMAND_SCHEMA = {
    "type": "object",
    "properties": {
        "commands": {"type": "array", "items": {"oneOf": _COMMANDS["oneOf"]}},
        "reply": {"type": "string"},
        "question": _nullable({"type": "string"}),
        "options": {"type": "array", "items": {"type": "string"}},
        "mission_id": _nullable({"type": "string", "format": "uuid"}),
        "free_minutes": _nullable({"type": "integer", "minimum": 0, "maximum": 1440})
        | {"description": FREE_MINUTES},
    },
    "required": ["commands", "reply", "question", "options", "mission_id"],
    "additionalProperties": False,
    "$defs": _COMMANDS["$defs"],
}

BRIEF_SCHEMA = AIBriefReadSpec.model_json_schema()
SUGGEST_SCHEMA = AISuggestReadSpec.model_json_schema()
