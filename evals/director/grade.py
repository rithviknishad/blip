"""
Compares an answer with what the case expects, and checks that a case is well formed.

Pure Python, no Django, so that the tests in test_grade.py run in a blink.

The grammar of `expect` (data, not code):
- A plain value (string, number, true or false) must be equal. null, or a value that
  is left out, counts as absent.
- {"any_of": [...]}: one of the values (each one in this grammar).
- {"contains": "text"}: a string that has the text, ignoring case.
- {"absent": true}: null, empty, or left out.
- {"mission": "<key>"} and {"place": "<key>"}: the ID of that mission or place in the
  sample world, or in the case's `extra_missions` or `extra_places`.
- {"chapter": "festival"}: the ID of the chapter of sample-chapter.json, in a case that has
  `"chapter": true`.
- {"ref_of": <n>}: the `ref` that command n of the same answer gave to a new mission
  place or chapter. Used by `after`, `place_id` and `chapter_id` when a later command points at an earlier one.
- A list must have the same length and match item by item. A dict must not hold any
  key that is not listed, unless its value is null (so an unmentioned field is an error).
- `commands` lists the commands in order. `question` and `mission_id` are checked too.
  Left out, `question` must be absent. `mission_id` may then only be the mission of one of
  the commands: the contract calls it "the mission that `reply` is about".
- An argument that says the default of docs/contracts/README.md out loud is the same as one
  that is left out: `recurrence` once, `cancelled` false, the `occurrence_date` of today,
  and a mission that starts today.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SAMPLE = json.loads((ROOT / "docs/contracts/sample-world.json").read_text(encoding="utf-8"))
FESTIVAL = json.loads(
    (ROOT / "docs/contracts/sample-chapter.json").read_text(encoding="utf-8")
)
CHAPTERS = {FESTIVAL["chapter"]["key"]: FESTIVAL["chapter"]["id"]}

GROUPS = (
    "new-mission",
    "several-at-once",
    "roster-week",
    "change",
    "day-off-or-skip",
    "done-or-start",
    "question-back",
    "answer-question",
    "what-now",
    "malayalam-script",
    "malayalam-mixed",
    "malayalam-latin",
    "hidden-order",
    "travel",
    "chapter",
)
COMMAND_NAMES = {
    "create_mission",
    "update_mission",
    "set_days",
    "delete_mission",
    "create_chapter",
    "update_chapter",
    "move_chapter",
    "delete_chapter",
    "tick_items",
    "save_place",
    "delete_place",
    "start_navigation",
    "complete",
    "skip",
    "undo",
    "find_place",
    "list_missions",
    "unlock_area",
}
EVENT_VERBS = {"started", "arrived", "completed", "skipped"}
SPECIAL = {"any_of", "contains", "absent", "mission", "place", "chapter", "ref_of"}
OPEN = {"active", "overdue", "available", "upcoming"}
REQUIRED_REQUEST = ("id", "group", "now", "text", "expect")
REQUIRED_SNAPSHOT = ("id", "now", "next")
MISSING = object()


def ids_for(case):
    """Every key of this case (sample world plus its own extras) with its ID."""
    missions = {m["key"]: m["id"] for m in SAMPLE["missions"]}
    places = {p["key"]: p["id"] for p in SAMPLE["places"]}
    # Without the chapter, its missions are not in the snapshot either.
    for mission in FESTIVAL["missions"] if case.get("chapter") else []:
        missions[mission["key"]] = mission["id"]
    for mission in case.get("extra_missions", []):
        missions[mission["key"]] = mission["id"]
    for place in case.get("extra_places", []):
        places[place["key"]] = place["id"]
    return missions, places


# ---------- matching ----------


def _is_empty(value):
    return value is None or value is MISSING or value == "" or value == []


def _is_special(spec):
    return isinstance(spec, dict) and len(spec) == 1 and next(iter(spec)) in SPECIAL


def match(value, spec, ctx):
    """(ok, reason). `ctx` holds the IDs of the case and the refs of the answer."""
    if value is MISSING:
        value = None
    if _is_special(spec):
        (kind, arg), = spec.items()
        if kind == "absent":
            return (_is_empty(value), "wanted absent")
        if kind == "any_of":
            reasons = []
            for option in arg:
                ok, why = match(value, option, ctx)
                if ok:
                    return True, ""
                reasons.append(why)
            return False, f"none of {json.dumps(arg)} (" + "; ".join(reasons[:2]) + ")"
        if kind == "contains":
            ok = isinstance(value, str) and arg.lower() in value.lower()
            return (ok, f"wanted text containing {arg!r}, got {value!r}")
        if kind == "mission":
            want = ctx["missions"].get(arg)
            return (value == want, f"wanted mission {arg!r}, got {value!r}")
        if kind == "place":
            want = ctx["places"].get(arg)
            return (value == want, f"wanted place {arg!r}, got {value!r}")
        if kind == "chapter":
            want = CHAPTERS.get(arg)
            return (value == want, f"wanted chapter {arg!r}, got {value!r}")
        if kind == "ref_of":
            want = ctx["refs"][arg] if arg < len(ctx["refs"]) else None
            return (want is not None and value == want, f"wanted the ref of command {arg}")
    if isinstance(spec, dict):
        if not isinstance(value, dict):
            return False, f"wanted an object, got {value!r}"
        for key in sorted(set(spec) | set(value)):
            got = value.get(key)
            if key in spec:
                ok, why = match(got, spec[key], ctx)
                if not ok:
                    return False, f"{key}: {why}"
            elif got is not None:
                return False, f"{key} is not wanted, got {got!r}"
        return True, ""
    if isinstance(spec, list):
        if not isinstance(value, list) or len(value) != len(spec):
            return False, f"wanted {len(spec)} items, got {value!r}"
        for i, (got, want) in enumerate(zip(value, spec)):
            ok, why = match(got, want, ctx)
            if not ok:
                return False, f"item {i}: {why}"
        return True, ""
    if spec is None:
        return (value is None, f"wanted absent, got {value!r}")
    same_kind = isinstance(value, bool) == isinstance(spec, bool)
    return (same_kind and value == spec, f"wanted {spec!r}, got {value!r}")


def _without_defaults(args, wanted, today):
    """`args` without values that mean the same as nothing, unless the case names them."""
    defaults = {
        "recurrence": {"type": "once"},
        "cancelled": False,
        "occurrence_date": today,
        "starts_on": today,
        "optional": False,
        "with_missions": False,
        "ticked": True,
    }
    return {
        key: value
        for key, value in args.items()
        if key in wanted or key not in defaults or value != defaults[key]
    }


def grade_command(answer, expect, case):
    """(ok, reason) for one command answer against `expect`."""
    missions, places = ids_for(case)
    got = answer.get("commands", [])
    want = expect["commands"]
    if [c["name"] for c in got] != [c["name"] for c in want]:
        names = [c["name"] for c in got]
        return False, f"commands {names}, wanted {[c['name'] for c in want]}"
    refs = [c["args"].get("ref") for c in got]
    ctx = {"missions": missions, "places": places, "refs": refs}
    for i, (g, w) in enumerate(zip(got, want)):
        ok, why = match(_without_defaults(g["args"], w["args"], case["now"][:10]), w["args"], ctx)
        if not ok:
            return False, f"command {i} {g['name']} args: {why}"
    ok, why = match(answer.get("question"), expect.get("question", {"absent": True}), ctx)
    if not ok:
        return False, f"question: {why}"
    about = [c["args"]["mission_id"] for c in got if c["args"].get("mission_id")]
    ok, why = match(answer.get("mission_id"), expect.get("mission_id", {"any_of": [None, *about]}), ctx)
    if not ok:
        return False, f"mission_id: {why}"
    return True, ""


def grade_brief(answer, expect_next, case, snapshot):
    """
    (ok, reason, violation). `expect_next` is the list of acceptable mission keys.
    `violation` is True when the brief sends the user to a mission that is not open: as
    the next one, or by its title in the headline. The reason may name one, as in "make
    it, and the stall unlocks".
    """
    missions, _ = ids_for(case)
    wanted = {missions[k] for k in expect_next}
    nxt = answer.get("next_mission_id")
    status = {m["id"]: m["status"] for m in snapshot["missions"]}
    titles = {m["id"]: m["title"] for m in snapshot["missions"] if m["status"] not in OPEN}
    headline = answer.get("headline", "").lower()
    violation = next((title for title in titles.values() if title.lower() in headline), None)
    if violation is not None:
        return False, f"the headline names {violation!r}, which is not open", True
    if nxt is not None and status.get(nxt) not in OPEN:
        return False, f"next is {status.get(nxt)}", True
    if nxt not in wanted:
        got = next((k for k, v in missions.items() if v == nxt), nxt)
        return False, f"next is {got}, wanted one of {sorted(expect_next)}", False
    return True, "", False


# ---------- shape ----------


def _check_spec(spec, missions, places, where, problems):
    if _is_special(spec):
        (kind, arg), = spec.items()
        if kind == "any_of":
            if not isinstance(arg, list) or not arg:
                problems.append(f"{where}: any_of needs a list")
                return
            for option in arg:
                _check_spec(option, missions, places, where, problems)
        elif kind == "contains":
            if not isinstance(arg, str):
                problems.append(f"{where}: contains needs text")
        elif kind == "absent":
            if arg is not True:
                problems.append(f"{where}: absent is true")
        elif kind == "mission" and arg not in missions:
            problems.append(f"{where}: no mission {arg!r}")
        elif kind == "place" and arg not in places:
            problems.append(f"{where}: no place {arg!r}")
        elif kind == "chapter" and arg not in CHAPTERS:
            problems.append(f"{where}: no chapter {arg!r}")
        elif kind == "ref_of" and not isinstance(arg, int):
            problems.append(f"{where}: ref_of is a command number")
        return
    if isinstance(spec, dict):
        for key, child in spec.items():
            _check_spec(child, missions, places, f"{where}.{key}", problems)
    elif isinstance(spec, list):
        for i, child in enumerate(spec):
            _check_spec(child, missions, places, f"{where}[{i}]", problems)


def check_request(case, index=0):
    """A list of problems with one request case. Empty when it is well formed."""
    problems = []
    where = case.get("id", f"#{index}")
    for key in REQUIRED_REQUEST:
        if key not in case:
            problems.append(f"{where}: missing {key}")
    if problems:
        return problems
    if case["group"] not in GROUPS:
        problems.append(f"{where}: group {case['group']!r} is not one of the groups")
    if not isinstance(case["text"], str) or not case["text"].strip():
        problems.append(f"{where}: text is empty")
    missions, places = ids_for(case)
    expect = case["expect"]
    if not set(expect) <= {"commands", "question", "mission_id"} or "commands" not in expect:
        problems.append(f"{where}: expect holds commands, and question and mission_id only")
        return problems
    for i, command in enumerate(expect["commands"]):
        if command.get("name") not in COMMAND_NAMES:
            problems.append(f"{where}: command {i} name {command.get('name')!r}")
            continue
        if set(command) != {"name", "args"}:
            problems.append(f"{where}: command {i} holds name and args only")
        _check_spec(command.get("args", {}), missions, places, f"{where}.commands[{i}].args", problems)
    for name in ("question", "mission_id"):
        if name in expect:
            _check_spec(expect[name], missions, places, f"{where}.{name}", problems)
    for i, event in enumerate(case.get("events", [])):
        problems.extend(_check_event(event, missions, f"{where}.events[{i}]"))
    return problems


def check_snapshot_case(case, index=0):
    problems = []
    where = case.get("id", f"#{index}")
    for key in REQUIRED_SNAPSHOT:
        if key not in case:
            problems.append(f"{where}: missing {key}")
    if problems:
        return problems
    missions, places = ids_for(case)
    if not case["next"]:
        problems.append(f"{where}: next is empty")
    for key in case["next"]:
        if key not in missions:
            problems.append(f"{where}: next names no mission {key!r}")
    for i, event in enumerate(case.get("events", [])):
        problems.extend(_check_event(event, missions, f"{where}.events[{i}]"))
    return problems


def _check_event(event, missions, where):
    problems = []
    if set(event) != {"mission", "verb", "date", "time"}:
        return [f"{where}: keys are mission, verb, date and time"]
    if event["mission"] not in missions:
        problems.append(f"{where}: no mission {event['mission']!r}")
    if event["verb"] not in EVENT_VERBS:
        problems.append(f"{where}: verb {event['verb']!r}")
    return problems


def check_choices(requests, snapshots, built):
    """
    Every mission that a case calls a good choice must be open in the snapshot that the
    app builds for it. Otherwise the case asks for a mistake.
    """
    problems = []
    for name, cases in (("requests", requests), ("snapshots", snapshots)):
        for case in cases:
            missions, _ = ids_for(case)
            status = {m["id"]: m["status"] for m in built[name][case["id"]]["missions"]}
            spec = case.get("expect", {}).get("mission_id", {})
            wanted = case.get("next") or [
                option["mission"] for option in spec.get("any_of", [spec]) if "mission" in option
            ]
            for key in wanted:
                if status.get(missions[key]) not in OPEN:
                    problems.append(f"{case['id']}: {key} is {status.get(missions[key])}")
    return problems


def check_all(requests, snapshots):
    """Every problem in the two case files, as a list of sentences."""
    problems = []
    seen = set()
    for i, case in enumerate(requests + snapshots):
        if case.get("id") in seen:
            problems.append(f"duplicate id {case.get('id')!r}")
        seen.add(case.get("id"))
    for i, case in enumerate(requests):
        problems.extend(check_request(case, i))
    for i, case in enumerate(snapshots):
        problems.extend(check_snapshot_case(case, i))
    return problems
