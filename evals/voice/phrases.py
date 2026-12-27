"""
Loads phrases.json and checks its shape. `expect` has the form of the director evaluation,
so its own checks and its grader are used (evals/director/grade.py). Standard library only.
"""

import json
import re
import sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
# At the end: that folder has a run.py too.
sys.path.append(str(HERE.parent / "director"))

import grade  # noqa: E402

LANGUAGES = {"en": "English", "ml": "Malayalam", "mix": "Mixed"}
AT_LEAST = {"en": 18, "ml": 14, "mix": 14}
KEYS = {"id", "language", "spoken", "now", "events", "expect"}
# Whether the sample chapter is in the world of the phrase.
MAY_HAVE = {"chapter"}
MALAYALAM = re.compile(r"[\u0d00-\u0d7f]")
LATIN = re.compile(r"[A-Za-z]")
# How each kind of time is said. Every one of them has to be in the set.
TIMES = {
    "a clock time": r"\bat (ten|eight)\b|മണിക്ക്( |ാണ്)(?!ശേഷം|മുൻപ്)",
    "after a time": r"\bafter (two|four)\b|മണിക്ക് ശേഷം",
    "before a time": r"\bbefore five\b|മണിക്ക് മുൻപ്",
    "tomorrow": r"\btomorrow\b|നാളെ",
    "a weekday": r"day\b|ാഴ്ച",
    "a whole week": r"\bthis week\b|ഈ (ആഴ്ച|week)",
}


def load():
    return json.loads((HERE / "phrases.json").read_text(encoding="utf-8"))


def check_one(phrase, index):
    where = phrase.get("id", f"#{index}")
    if set(phrase) - MAY_HAVE != KEYS:
        return [f"{where}: it needs exactly {sorted(KEYS)}"]
    # A phrase is a request of the director evaluation, but for these two names.
    case = {**phrase, "text": phrase["spoken"], "group": grade.GROUPS[0]}
    problems = grade.check_request(case, index)
    if not re.fullmatch(r"[a-z]+(-[a-z]+)+", where):
        problems.append(f"{where}: an ID is small letters with single dashes, for the file names")
    if re.search(r"\d", phrase["spoken"]):
        problems.append(f"{where}: numbers are written in words, as they are said")
    scripts = (bool(LATIN.search(phrase["spoken"])), bool(MALAYALAM.search(phrase["spoken"])))
    if {"en": (True, False), "ml": (False, True), "mix": (True, True)}.get(phrase["language"]) != scripts:
        problems.append(f"{where}: the letters do not fit the language {phrase['language']!r}")
    return problems


def check(phrases):
    """Every problem, as a list of sentences."""
    problems = [line for i, phrase in enumerate(phrases) for line in check_one(phrase, i)]
    if problems:
        return problems
    problems += [f"duplicate ID {key!r}" for key, n in Counter(p["id"] for p in phrases).items() if n > 1]
    languages = Counter(p["language"] for p in phrases)
    problems += [f"{languages[key]} phrases in {key}, at least {n} are needed" for key, n in AT_LEAST.items() if languages[key] < n]
    used = {c["name"] for p in phrases for c in p["expect"]["commands"]}
    problems += [f"no phrase for the command {name}" for name in sorted(grade.COMMAND_NAMES - used)]
    everything = "\n".join(p["spoken"] for p in phrases)
    problems += [f"no phrase says {kind}" for kind, words in TIMES.items() if not re.search(words, everything)]
    return problems


def chosen(only):
    """The phrases to run. Stops with exit code 2 when the file or a name is wrong."""
    phrases = load()
    problems = check(phrases)
    names = set(filter(None, only.split(",")))
    problems += [f"no phrase named {name}" for name in sorted(names - {p.get("id") for p in phrases})]
    if problems:
        print("\n".join(problems), file=sys.stderr)
        raise SystemExit(2)
    return [p for p in phrases if not names or p["id"] in names]
