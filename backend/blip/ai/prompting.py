"""What the model reads: the snapshot, the calendar and the request, in fixed blocks."""

import json
from datetime import date, timedelta

from blip.ai.checks import WEEKDAYS
from blip.ai.spec import AISuggestRequestSpec, EarlierTurnSpec, SnapshotSpec


def _json_block(value):
    # `<` becomes \u003c, so a title cannot close the block early.
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    return text.replace("<", "\\u003c")


def calendar(now):
    """Fourteen days from the local date of `now`, such as 'Monday 2026-12-28 (today)'."""
    today = date.fromisoformat(now[:10])
    lines = []
    for offset in range(14):
        day = today + timedelta(days=offset)
        label = {0: " (today)", 1: " (tomorrow)"}.get(offset, "")
        lines.append(f"{WEEKDAYS[day.weekday()]} {day.isoformat()}{label}")
    return "\n".join(lines)


def user_message(
    snapshot: SnapshotSpec,
    text: str | None = None,
    earlier: list[EarlierTurnSpec] | tuple = (),
):
    blocks = [
        f"<snapshot>\n{_json_block(snapshot.model_dump(mode='json'))}\n</snapshot>",
        f"<calendar>\n{calendar(snapshot.now)}\n</calendar>",
    ]
    if earlier:
        turns = [turn.model_dump(mode="json") for turn in earlier]
        blocks.append(f"<earlier>\n{_json_block(turns)}\n</earlier>")
    if text is not None:
        blocks.append(f"<request>\n{text}\n</request>")
    return "\n\n".join(blocks)


def suggest_message(request: AISuggestRequestSpec):
    candidates = [c.model_dump(mode="json") for c in request.candidates]
    return "\n\n".join(
        [
            user_message(request.snapshot),
            f"<free_minutes>\n{request.free_minutes}\n</free_minutes>",
            f"<candidates>\n{_json_block(candidates)}\n</candidates>",
        ]
    )
