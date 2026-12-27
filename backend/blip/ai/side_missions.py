"""
Chooses side missions out of the places that the app found.

The app has left out what is closed, too far or already planned. This looks once more,
from what little it is told, because a small model is bad at such sums. What can't work
never reaches it, so it can't be offered.
"""

import re
from datetime import datetime
from pathlib import Path

from blip.ai.checks import FINISHED, check_suggest
from blip.ai.prompting import suggest_message
from blip.ai.schemas import SUGGEST_SCHEMA
from blip.ai.service import ask
from blip.ai.spec import AISuggestReadSpec, AISuggestRequestSpec, MissionStatus

SUGGEST_PROMPT = (Path(__file__).parent / "prompts" / "suggest.md").read_text(
    encoding="utf-8"
)

# As in frontend/src/ai/side-missions/fits.ts: on foot, a quarter of the time for the way
# there, and twenty minutes for the place itself.
METRES_A_MINUTE = 60
SHARE_OF_THE_WAY = 0.25
STAY_MINUTES = 20
DISTANCE = re.compile(r"about (\d+) (m|km)")
# "about 700 m" may be 650 m, and "about 2 km" may be 1.5 km. The app knows it exactly.
ROUNDED = {"m": (1, 50), "km": (1000, 500)}
NOT_PLANNED = {*FINISHED, MissionStatus.missed, MissionStatus.dormant}


def choose(user, request: AISuggestRequestSpec) -> AISuggestReadSpec:
    """At most three offers, the best first. Nothing is asked when nothing can fit."""
    planned = {
        m.place for m in request.snapshot.missions if m.status not in NOT_PLANNED
    }
    candidates = [
        candidate
        for candidate in request.candidates
        if candidate.name not in planned and fits(candidate, request)
    ]
    if not candidates:
        return AISuggestReadSpec(suggestions=[])
    request = request.model_copy(update={"candidates": candidates})
    return ask(
        user,
        "suggest",
        SUGGEST_PROMPT,
        suggest_message(request),
        SUGGEST_SCHEMA,
        lambda data: check_suggest(data, request),
        think=False,
    )


def fits(candidate, request):
    way = 0
    if candidate.distance:
        number, unit = DISTANCE.fullmatch(candidate.distance).groups()
        size, less = ROUNDED[unit]
        way = max(0, int(number) * size - less) / METRES_A_MINUTE
    if way > request.free_minutes * SHARE_OF_THE_WAY:
        return False
    if candidate.open_until is None:
        return True
    now, closes = map(
        datetime.fromisoformat, (request.snapshot.now, candidate.open_until)
    )
    return (closes - now).total_seconds() / 60 >= way + STAY_MINUTES
