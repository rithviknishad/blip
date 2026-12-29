"""
The checks that every AI answer passes before the server uses it. Each row of the table
in docs/contracts/README.md, "The server checks every AI answer", is one check here.

`Refused` carries one plain sentence for the model. The sentences hold no text from the
request, the snapshot or the answer, so they can be logged.
"""

import re
import string
import unicodedata
from datetime import date
from uuid import UUID

import jsonschema
from pydantic import ValidationError

from blip.ai.schemas import BRIEF_SCHEMA, COMMAND_SCHEMA, SUGGEST_SCHEMA
from blip.ai.spec import (
    AIBriefReadSpec,
    AICommandReadSpec,
    AISuggestReadSpec,
    AISuggestRequestSpec,
    MissionStatus,
    SnapshotSpec,
)

WEEKDAYS = (
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
)
OPEN = {
    MissionStatus.active,
    MissionStatus.overdue,
    MissionStatus.available,
    MissionStatus.upcoming,
}
KEPT_IN_ORDER = {*OPEN, MissionStatus.locked}
FINISHED = {MissionStatus.done, MissionStatus.skipped}
MAX_HEADLINE = 90
MAX_REASON = 140
MAX_OFFER_REASON = 110
HOURS, MINUTES, TWELVE = 24, 60, 12

# Quotes and dashes that may sit at the edge of a word.
PUNCTUATION = (
    string.punctuation + "\u201c\u201d\u2018\u2019\u00ab\u00bb\u2014\u2013\u2026"
)
# 12-hour: "6:40 pm", "9 pm", "9PM", "9 p.m.". A letter after "am" or "pm" is a word, not a time.
TWELVE_HOUR = re.compile(
    r"\b(\d{1,2})(?::(\d{2}))?\s?([ap])\.?m\.?(?![a-z])", re.IGNORECASE
)
# 24-hour, unless a 12-hour marker follows.
TWENTY_FOUR_HOUR = re.compile(
    r"\b(\d{1,2}):(\d{2})\b(?!\s?[ap]\.?m(?![a-z]))", re.IGNORECASE
)
CLOCK_IN_TEXT = re.compile(r"(\d{1,2}):(\d{2})")
# What a place is like. Nobody told the AI, so it can only be made up.
PRAISE = re.compile(
    r"\b(quiet|peaceful|famous|popular|lovely|beautiful|charming|stunning|historic|"
    r"co[sz]y|delicious|best)\b",
    re.IGNORECASE,
)
DIGITS = re.compile(r"\d+")
DAY_WORD = re.compile(r"\b(" + "|".join(WEEKDAYS) + r"|tomorrow)\b", re.IGNORECASE)

SHAPE = "The answer does not have the shape that the schema asks for."
UNKNOWN_ID = "An ID is not in the snapshot and was not made earlier in this answer."
SCRIPT = (
    "Write the answer in English, with Latin letters, except for names in the snapshot."
)
UNKNOWN_ITEM = "An item is not on that list. Use its text exactly as it is there."
FINISHED_MISSION = "A finished mission can only be undone."
QUESTION_ALONE = "A question is asked alone, or with one place search."
EMPTY = "Say what was done, or ask one question."
NEXT_NOT_OPEN = "The next mission must be one of the open ones."
HEADLINE_LONG = "The headline is over 90 characters."
REASON_LONG = "The reason is over 140 characters."
CLOCK = "A clock time is not in the snapshot."
UNDO_EVENT = "Undo without an event ID: leave it out, and undo the last change."
UNKNOWN_REF = "Use only refs of the candidates, each at most once."
NAME = "Each title has to hold the name of its candidate, exactly as it is given."
OFFER_LONG = "A reason is over 110 characters."
NUMBER = "A number is not in the request."
MADE_UP = "You can't know what a place is like, such as quiet or famous. Leave it out."
DAY = "A day is named that is not the day the next mission starts or ends."


class Refused(Exception):  # noqa: N818 (the name is in the packet)
    """One sentence for the model. See the module doc: no user text in it."""


def check_command(data, snapshot: SnapshotSpec, text: str) -> AICommandReadSpec:
    """
    `text` is the request. The answer may be in any language, so the request is not
    checked against it, and it is not needed here; it is kept for the callers.
    """
    answer = _shape(data, COMMAND_SCHEMA, AICommandReadSpec)
    _check_command_ids(data, snapshot)
    _check_items(data["commands"], snapshot)
    _check_not_finished(data["commands"], snapshot)
    _check_undo(data["commands"])
    _check_question(data)
    _check_script(_strings(data), snapshot)
    return answer


def check_brief(data, snapshot: SnapshotSpec) -> AIBriefReadSpec:
    brief = _shape(data, BRIEF_SCHEMA, AIBriefReadSpec)
    mission = next(
        (m for m in snapshot.missions if m.id == brief.next_mission_id), None
    )
    if mission is None or mission.status not in OPEN:
        raise Refused(NEXT_NOT_OPEN)
    if len(brief.headline) > MAX_HEADLINE:
        raise Refused(HEADLINE_LONG)
    if len(brief.reason) > MAX_REASON:
        raise Refused(REASON_LONG)
    texts = [brief.headline, brief.reason]
    _check_clock(texts, snapshot)
    _check_days(texts, mission, snapshot)
    _check_script(texts, snapshot)
    return _repaired_order(brief, snapshot)


def check_suggest(data, request: AISuggestRequestSpec) -> AISuggestReadSpec:
    """Every offer is about a real candidate, names it, and says nothing it can't know."""
    answer = _shape(data, SUGGEST_SCHEMA, AISuggestReadSpec)
    candidates = {candidate.ref: candidate for candidate in request.candidates}
    refs = [suggestion.ref for suggestion in answer.suggestions]
    if len(set(refs)) < len(refs) or not candidates.keys() >= set(refs):
        raise Refused(UNKNOWN_REF)
    for suggestion in answer.suggestions:
        candidate = candidates[suggestion.ref]
        if _plain(candidate.name) not in _plain(suggestion.title):
            raise Refused(NAME)
        if len(suggestion.reason) > MAX_OFFER_REASON:
            raise Refused(OFFER_LONG)
        texts = [suggestion.title, suggestion.reason]
        _check_clock(texts, request.snapshot, candidate)
        known = f"{request.free_minutes} {candidate.name} {candidate.distance}"
        _check_numbers(texts, set(DIGITS.findall(known)))
        own = [text.replace(candidate.name, "") for text in texts]
        # It is for now, so no day has a place in it.
        if any(DAY_WORD.search(text) for text in own):
            raise Refused(DAY)
        if any(PRAISE.search(text) for text in own):
            raise Refused(MADE_UP)
        _check_script(texts, request.snapshot, candidate)
    return answer


def _plain(name):
    """Words without accents, signs and capitals, between spaces, to look for one name."""
    letters = unicodedata.normalize("NFKD", name.casefold())
    kept = "".join(char for char in letters if not unicodedata.combining(char))
    words = "".join(char if char.isalnum() else " " for char in kept).split()
    return f" {' '.join(words)} "


def _check_numbers(texts, known):
    for text in texts:
        without_clocks = TWENTY_FOUR_HOUR.sub(" ", TWELVE_HOUR.sub(" ", text))
        if not known.issuperset(DIGITS.findall(without_clocks)):
            raise Refused(NUMBER)


def _shape(data, schema, spec):
    try:
        jsonschema.Draft202012Validator(
            schema, format_checker=jsonschema.FormatChecker()
        ).validate(data)
        return spec.model_validate(data)
    except (jsonschema.ValidationError, ValidationError):
        raise Refused(SHAPE) from None


def _norm(value):
    """A UUID as the snapshot writes it, or None when it is not one."""
    try:
        return str(UUID(value))
    except (ValueError, TypeError, AttributeError):
        return None


def _known(value, allowed, refs):
    return _norm(value) in allowed or value in refs


def _check_command_ids(data, snapshot):
    missions = {str(m.id) for m in snapshot.missions}
    places = {str(p.id) for p in snapshot.places}
    chapters = {str(c.id) for c in snapshot.chapters}
    refs = set()
    for command in data["commands"]:
        args = command["args"]
        if "mission_id" in args and not _known(args["mission_id"], missions, refs):
            raise Refused(UNKNOWN_ID)
        for name, known in (("place_id", places), ("chapter_id", chapters)):
            # Null takes a mission out of its chapter, and has no ID to check.
            if args.get(name) is not None and not _known(args[name], known, refs):
                raise Refused(UNKNOWN_ID)
        for mission_id in args.get("after", []):
            if not _known(mission_id, missions, refs):
                raise Refused(UNKNOWN_ID)
        if "ref" in args:
            refs.add(args["ref"])
    # The app opens this mission itself, so it cannot be a ref the dispatcher replaces.
    if data["mission_id"] is not None and _norm(data["mission_id"]) not in missions:
        raise Refused(UNKNOWN_ID)


def _check_items(commands, snapshot):
    """The app finds an item by its text, so it has to be one that is there."""
    lists = {str(owner.id): owner for owner in [*snapshot.missions, *snapshot.chapters]}
    for command in commands:
        args = command["args"]
        if command["name"] != "tick_items":
            continue
        owner = lists.get(_norm(args.get("mission_id") or args.get("chapter_id")))
        texts = {item.text.casefold() for item in owner.checklist} if owner else set()
        if not {item.strip().casefold() for item in args["items"]} <= texts:
            raise Refused(UNKNOWN_ITEM)


def _check_undo(commands):
    """The snapshot holds no events, so an event ID from the AI is invented."""
    for command in commands:
        if command["name"] == "undo" and "event_id" in command["args"]:
            raise Refused(UNDO_EVENT)


def _check_not_finished(commands, snapshot):
    status = {str(m.id): m.status for m in snapshot.missions}
    for command in commands:
        # Who packs on the evening before ticks for the next turn, after this one is done.
        if command["name"] in ("undo", "tick_items"):
            continue
        if status.get(_norm(command["args"].get("mission_id"))) in FINISHED:
            raise Refused(FINISHED_MISSION)


def _check_question(data):
    commands = data["commands"]
    if data["question"] is not None:
        alone = not commands or (
            len(commands) == 1 and commands[0]["name"] == "find_place"
        )
        if not alone:
            raise Refused(QUESTION_ALONE)
    elif (
        not commands
        and not data["reply"].strip()
        # The app says what it found
        and data.get("free_minutes") is None
        and data.get("nearby") is None
    ):
        raise Refused(EMPTY)


def _check_clock(texts, *sources):
    known = {
        int(hour) * MINUTES + int(minute)
        for source in sources
        for text in _strings(source.model_dump(mode="json"))
        for hour, minute in CLOCK_IN_TEXT.findall(text)
    }
    for text in texts:
        for hour, minute, meridiem in TWELVE_HOUR.findall(text):
            marker = "PM" if meridiem.lower() == "p" else "AM"
            if not _clock_in(int(hour), int(minute or 0), known, marker):
                raise Refused(CLOCK)
        for hour, minute in TWENTY_FOUR_HOUR.findall(text):
            if not _clock_in(int(hour), int(minute), known, ""):
                raise Refused(CLOCK)


def _clock_in(hour, minute, known, meridiem):
    """A clock time in the snapshot. `meridiem` is AM, PM, or empty for 24 hours."""
    if meridiem:
        if not 1 <= hour <= TWELVE:
            return False
        hour = hour % TWELVE + (TWELVE if meridiem == "PM" else 0)
    elif hour >= HOURS:
        return False
    return minute < MINUTES and hour * MINUTES + minute in known


def _check_days(texts, mission, snapshot):
    dates = [
        date.fromisoformat(v[:10]) for v in (mission.starts_at, mission.ends_at) if v
    ]
    allowed = {WEEKDAYS[day.weekday()].lower() for day in dates}
    today = date.fromisoformat(snapshot.now[:10])
    if any((day - today).days == 1 for day in dates):
        allowed.add("tomorrow")
    for text in texts:
        for word in DAY_WORD.findall(text):
            if word.lower() not in allowed:
                raise Refused(DAY)


def _check_script(texts, *sources):
    known = set()
    for source in sources:
        for text in _strings(source.model_dump(mode="json")):
            known.update(_words(text))
    for text in texts:
        for word in _words(text):
            if word in known:
                continue
            if any(
                char.isalpha() and "LATIN" not in unicodedata.name(char, "")
                for char in word
            ):
                raise Refused(SCRIPT)


def _words(text):
    return [word for word in (raw.strip(PUNCTUATION) for raw in text.split()) if word]


def _repaired_order(brief, snapshot):
    """Repaired, not refused: drop what is unknown, finished or repeated; next goes first."""
    status = {m.id: m.status for m in snapshot.missions}
    ordered = []
    for mission_id in brief.order:
        if status.get(mission_id) in KEPT_IN_ORDER and mission_id not in ordered:
            ordered.append(mission_id)
    nxt = brief.next_mission_id
    ordered = [nxt, *(m for m in ordered if m != nxt)]
    return brief.model_copy(update={"order": ordered})


def _strings(value):
    """Every string in a value, however deep. Keys are not text the user sees."""
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for child in value.values():
            yield from _strings(child)
    elif isinstance(value, list):
        for child in value:
            yield from _strings(child)
