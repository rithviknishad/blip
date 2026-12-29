"""
The JSON Schemas that the providers are asked to fit. The command schema comes from the
frozen `commands.schema.json`, next to this file.
"""

import json
from pathlib import Path

from blip.ai.spec import AIBriefReadSpec, AISuggestReadSpec, NearbySpec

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

# The model knows the words of OpenStreetMap, and the map of the app is made of them. So any
# kind of place works, and none is listed in the app.
NEARBY = (
    "Set it when they want to find a kind of place around them now, in any language: "
    "'find food nearby', 'where is the closest pharmacy', 'is there an ATM here', 'I'm "
    "hungry', 'I need petrol'. The app looks on the map by itself and says what it found. So "
    "leave `commands` and `reply` empty and `question` null: never ask where, and never say "
    "what there is. It has to be all that they ask for. "
    "Null for one place that they call by its name, for a place in the snapshot, for "
    "something to do, such as 'buy medicine tomorrow' or 'lunch at one', and for time to "
    "spare without a kind of place, which is `free_minutes`."
)
NEARBY_FIELDS = {
    "what": "The kind in plural, in small English letters, as in '5 pharmacies on the "
    "map': 'food places', 'ATMs', 'petrol stations', 'biryani places'.",
    "kinds": "Every value that OpenStreetMap has for it, as in amenity=restaurant or "
    "shop=supermarket, without the key. Food is restaurant, fast_food, cafe and "
    "food_court; coffee is cafe; cash is atm and bank; groceries are supermarket, "
    "convenience and greengrocer; a doctor is clinic, doctors and hospital; a temple, a "
    "church and a mosque are all place_of_worship.",
    "words": "Only for something that not every place of these kinds has, such as a dish, "
    "a cuisine or a religion: what the name or the cuisine would say, in small letters, "
    "with its other spellings, such as 'biryani' and 'biriyani'. For temples always "
    "'temple', 'hindu' and 'kshetram'. Otherwise empty.",
}


def _nearby():
    schema = NearbySpec.model_json_schema()
    del schema["title"], schema["description"]
    fields = {
        name: {
            **{k: v for k, v in field.items() if k not in {"title", "examples"}},
            "description": NEARBY_FIELDS[name],
        }
        for name, field in schema["properties"].items()
    }
    return {**schema, "properties": fields, "required": list(fields)}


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
        "nearby": _nullable(_nearby()) | {"description": NEARBY},
    },
    "required": ["commands", "reply", "question", "options", "mission_id"],
    "additionalProperties": False,
    "$defs": _COMMANDS["$defs"],
}

BRIEF_SCHEMA = AIBriefReadSpec.model_json_schema()
SUGGEST_SCHEMA = AISuggestReadSpec.model_json_schema()
