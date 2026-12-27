"""
How many spoken requests end in the right command, how long that takes and what it costs.

Run from backend/, after snapshots.ts and record.py (`make eval-voice` does all three):
  uv run --locked python ../evals/voice/run.py --provider fake
  uv run --locked --with websockets==17.4 python ../evals/voice/run.py --provider live --set street
  ... --provider live --set own --recordings ~/blip-recordings

Each recording goes the way of the app: a session from the route `voice/session/`, the sound
at real speed to the listening service with that session's token and options, the words to
the route `ai/command/` (which calls `blip.ai.service.ask`), and the answer to the grader of
the director evaluation. The database is a throwaway one with the sample world in it.

Exit codes: 0 passed (or a fake run, which is not scored), 1 under 90 % right or stopped at
the limit, 2 a file or an argument is wrong. No key is read here: the app's adapters do that.
"""

import argparse
import json
import logging
import os
import re
import sys
import threading
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from pathlib import Path
from statistics import median
from time import perf_counter
from unittest import mock

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path[:0] = [str(HERE), str(ROOT / "backend")]

import phrases  # noqa: E402
import sound  # noqa: E402
from phrases import LANGUAGES, grade  # noqa: E402
from providers import PROVIDERS, Heard, Sound, get_voice, settings_for  # noqa: E402
from record import FOLDERS  # noqa: E402
from words import wrong_words  # noqa: E402

PASS_MARK = 0.90
MINE = threading.local()  # what the text model used for the recording of this thread
LOCK = threading.Lock()


def parse_args():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    p.add_argument("--provider", required=True, choices=PROVIDERS)
    p.add_argument("--set", default="clean", choices=("clean", "street", "own"))
    p.add_argument("--recordings", type=Path, help="needed for the set `own`: a folder outside of the repo")
    p.add_argument("--only", default="", help="comma-separated phrase IDs")
    p.add_argument("--workers", type=int, default=4)
    p.add_argument("--repeat", type=int, default=1, help="how many times each recording is played")
    p.add_argument("--limit", type=float, default=0.50, help="stop before the next recording once the estimated cost passes this many dollars")
    p.add_argument("--option", action="append", default=[], metavar="NAME=VALUE", help="try another value of the session's `options`")
    p.add_argument("--words", default="", help="comma-separated words for the listening service, before those of the app")
    p.add_argument("--street-db", type=float, help="how far the street is below the voice in the set `street` (as recorded: 3)")
    p.add_argument("--heard", type=Path, help="a results file: ask the text model again with the words of that run, and play nothing")
    p.add_argument("--prompt", type=Path, help="try other instructions than backend/blip/ai/prompts/command.md")
    p.add_argument("--label", default="", help="added to the name of the results file")
    args = p.parse_args()
    if args.workers < 1 or args.repeat < 1 or args.limit <= 0:
        p.error("--workers, --repeat and --limit must be above zero")
    if args.set == "own":
        problem = own_folder_problem(args.recordings)
        if problem:
            p.error(problem)
    try:
        args.option = {name: json_or_text(value) for name, value in (o.split("=", 1) for o in args.option)}
    except ValueError:
        p.error("--option needs NAME=VALUE")
    args.recordings = args.recordings or FOLDERS[args.provider]
    return args


def own_folder_problem(folder):
    """The user's own voice never gets into a repo, so no folder of one is taken."""
    if folder is None or not folder.is_dir():
        return "--set own needs --recordings with a folder that is there"
    folder = folder.resolve()
    if any((parent / ".git").exists() for parent in (folder, *folder.parents)):
        return "your own recordings must be outside of the repo, and of any other one"
    return None


def json_or_text(value):
    try:
        return json.loads(value)
    except json.JSONDecodeError:
        return value


def find_recordings(args, wanted):
    """(phrase, file) for each one. A file is named <phrase id>, or <phrase id>--anything."""
    by_id = {phrase["id"]: phrase for phrase in wanted}
    found = []
    for file in sorted(args.recordings.iterdir()) if args.recordings.is_dir() else []:
        name, _, take = file.stem.partition("--")
        if args.set != "own" and take.endswith("-street") != (args.set == "street"):
            continue
        if name in by_id and file.suffix.lower() in {".wav", ".m4a", ".mp3", ".aac", ".ogg", ".flac", ".webm"}:
            found.append((by_id[name], file))
    missing = by_id.keys() - {phrase["id"] for phrase, _ in found}
    if missing and args.set == "own" and found:
        print(f"no recording of {len(missing)} phrases, they are left out: {', '.join(sorted(missing))}")
    elif missing:
        print(f"no recording of {', '.join(sorted(missing))} in {args.recordings}. Run record.py first", file=sys.stderr)
        raise SystemExit(2)
    order = list(by_id)
    return sorted(found, key=lambda job: (order.index(job[0]["id"]), job[1].name))


def load_sound(file, phrase, street_db):
    # The street goes on, so the last word is found in the quiet copy.
    clean = file.with_name(file.name.replace("-street.", "."))
    voice = sound.read(clean)
    if clean == file:
        pcm = voice
    else:
        pcm = sound.on_the_street(voice, clean.stem, street_db) if street_db else sound.read(file)
    return Sound(pcm, sound.end_of_speech(voice), phrase["spoken"])


def listen(client, voice, recording, options):
    response = client.post("/api/v1/voice/session/", format="json")
    if response.status_code != 200:
        return Heard(problem=f"voice/session/ answered {response.status_code}")
    session = response.data
    return voice.hear({**session, "options": {**session["options"], **options}}, recording)


def think(client, snapshot, text):
    """(answer, or None and why)"""
    body = {"text": text, "earlier": [], "snapshot": snapshot, "source": "voice"}
    response = client.post("/api/v1/ai/command/", body, format="json")
    if response.status_code != 200:
        return None, f"ai/command/ answered {response.status_code}"
    return json.loads(response.content), ""


def without_words(reason):
    """A reason of the grader without what was heard: names of commands and fields stay."""
    if reason.startswith("commands "):
        return reason
    return re.split(r": (?:wanted|none of)| is not wanted", reason)[0]


def hear_and_think(client, phrase, file, ctx):
    """(what was heard, its words, the answer or None, why it is wrong, seconds of thinking)"""
    args = ctx["args"]
    if args.heard:
        heard = Heard(ctx["heard"][file.stem])
    else:
        heard = listen(client, ctx["voice"], load_sound(file, phrase, args.street_db), args.option)
    text = " ".join(words for words, _ in heard.sentences)
    if not text:
        return heard, "", None, f"heard nothing ({heard.problem or 'no words came back'})", None
    started = perf_counter()
    answer, reason = think(client, ctx["snapshots"][phrase["id"]], text)
    seconds = perf_counter() - started
    if answer:
        _, reason = grade.grade_command(answer, phrase["expect"], phrase)
    return heard, text, answer, reason, seconds


def try_one(job, ctx):
    from django.db import connection
    from rest_framework.test import APIClient

    phrase, file = job
    MINE.costs = []
    client = APIClient()
    client.force_authenticate(ctx["user"])
    try:
        heard, text, answer, reason, thinking = hear_and_think(client, phrase, file, ctx)
    except Exception as error:  # a crash is a wrong answer, and the run goes on
        heard, text, answer, reason, thinking = Heard(), "", None, f"error {type(error).__name__}", None
    finally:
        connection.close()
    wait = heard.sentences[-1][1] if text else None
    wrong, said = wrong_words(phrase["spoken"], text)
    result = {
        "id": phrase["id"],
        "language": phrase["language"],
        "right": not reason,
        "reason": reason,
        "sentences": len(heard.sentences),
        "wrong_words": wrong,
        "words": said,
        "text_after": round(wait, 2) if text else None,
        "command_after": round(wait + thinking, 2) if text else None,
        "cost": float(heard.cost + sum(MINE.costs, Decimal(0))),
    }
    if ctx["args"].set == "own":
        return {**result, "reason": without_words(reason)}
    commands = answer and {key: answer[key] for key in ("commands", "reply", "question", "mission_id")}
    return {**result, "recording": file.stem, "heard": text, "answer": commands}


def run_all(jobs, ctx):
    spent, limit = Decimal(0), Decimal(str(ctx["args"].limit))

    def task(job):
        nonlocal spent
        with LOCK:
            if spent >= limit:
                return None
        result = try_one(job, ctx)
        with LOCK:
            spent += Decimal(str(result["cost"]))
        return result

    with ThreadPoolExecutor(ctx["args"].workers) as pool:
        results = [result for result in pool.map(task, jobs) if result]
    return results, spent


def table(results):
    def row(name, items):
        text = [r["text_after"] for r in items if r["text_after"] is not None]
        command = [r["command_after"] for r in items if r["command_after"] is not None]
        waits = "".join(f"{median(w):>9.2f}{max(w):>9.2f}" if w else f"{'-':>9}{'-':>9}" for w in (text, command))
        share = sum(r["wrong_words"] for r in items) / sum(r["words"] for r in items)
        right = sum(r["right"] for r in items)
        print(f"{name:<11}{right:>6}{len(items):>7}{right / len(items):>8.1%}{share:>13.1%}{waits}{sum(r['cost'] for r in items):>9.4f}")

    print(f"{'':<11}{'':>6}{'':>7}{'':>8}{'wrong':>13}{'text after':>18}{'command after':>18}")
    print(f"{'language':<11}{'right':>6}{'total':>7}{'':>8}{'words':>13}{'median':>9}{'slowest':>9}{'median':>9}{'slowest':>9}{'cost $':>9}")
    for key, name in LANGUAGES.items():
        if items := [r for r in results if r["language"] == key]:
            row(name, items)
    row("all", results)


def report(results, total, spent, args):
    # The fake text model answers everything the same, so being wrong is no news.
    if args.provider != "fake":
        for r in results:
            if not r["right"]:
                print(f"FAIL {r.get('recording', r['id'])}: {r['reason']}")
                if r.get("heard"):
                    print(f"     heard: {r['heard']}")
    print()
    if results:
        table(results)
    cut = Counter(r.get("recording", r["id"]) for r in results if r["sentences"] > 1)
    print(f"cut by a pause, and joined here: {len(cut)} of {len(results)}{': ' + ', '.join(cut) if cut else ''}")
    # What was not run counts as wrong, so a run that was stopped cannot pass.
    share = sum(r["right"] for r in results) / total
    if len(results) < total:
        print(f"STOPPED at the limit: {total - len(results)} recordings not run")
    print(f"right: {share:.1%}, pass mark {PASS_MARK:.0%}; spent ${spent:.4f} (limit ${args.limit:.2f})")
    return share


def write_results(results, share, spent, args, models):
    kind = "fake" if args.provider == "fake" else args.set
    name = "-".join(filter(None, [date.today().isoformat(), kind, args.label]))
    path = HERE / "results" / f"{name}.json"
    path.parent.mkdir(exist_ok=True)
    summary = {
        "date": date.today().isoformat(),
        "set": args.set,
        "models": sorted(models),
        "options_changed": args.option,
        "words_added": args.words if args.set != "own" else bool(args.words),
        "words_from": args.heard and args.heard.name,
        "prompt_changed": bool(args.prompt),
        "share_right": round(share, 4),
        "spent_dollars": float(spent),
    }
    lines = ",\n".join(f"  {json.dumps(r, ensure_ascii=False)}" for r in results)
    text = json.dumps(summary, ensure_ascii=False, indent=1)[:-2]
    path.write_text(f'{text},\n "recordings": [\n{lines}\n ]\n}}\n', encoding="utf-8")
    print(f"results: {path.relative_to(ROOT)}")


def main():
    args = parse_args()
    wanted = phrases.chosen(args.only)
    jobs = find_recordings(args, wanted) * args.repeat
    snapshots_file = HERE / ".build/snapshots.json"
    snapshots = json.loads(snapshots_file.read_text(encoding="utf-8")) if snapshots_file.exists() else {}
    if missing := {p["id"] for p in wanted} - snapshots.keys():
        print(f"no snapshot of {', '.join(sorted(missing))}. Run snapshots.ts first", file=sys.stderr)
        return 2

    os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings.test"
    import django

    django.setup()
    from django.conf import settings
    from django.core.management import call_command
    from django.db import connection

    from blip.ai import service, views
    from blip.ai.providers import get_text_provider
    from blip.users.models import User
    from blip.voice import views as voice_views
    from blip.voice.words import MAX_WORDS, words_for

    for name, value in settings_for(args.provider).items():
        setattr(settings, name, value)
    for name in ("blip.ai", "httpx2"):  # a line for each request
        logging.getLogger(name).setLevel(logging.WARNING)
    # Each session is counted at the most it can cost, far over the truth. `--limit` counts.
    settings.BLIP_MONTHLY_LIMIT = 1000
    more = [word.strip() for word in args.words.split(",") if word.strip()]
    voice_views.words_for = lambda user: [*more, *words_for(user)][:MAX_WORDS]
    get_text_provider()  # loading its library takes seconds, and is no part of a wait
    if args.prompt:
        views.COMMAND_PROMPT = args.prompt.read_text(encoding="utf-8")
    models = set()

    def record_usage(user, kind, usage, started_at, keep=service.record_usage):
        MINE.costs.append(usage.cost)
        models.add(usage.model)
        keep(user, kind, usage, started_at)

    name = connection.settings_dict["NAME"]
    connection.creation.create_test_db(verbosity=0, autoclobber=True)
    try:
        user = User.objects.create(username="voice-eval")
        # It gives the listening service the names of the places and the words of the missions.
        with open(os.devnull, "w") as nowhere:
            call_command("load_sample_world", user.username, stdout=nowhere)
        user.refresh_from_db()
        heard = json.loads(args.heard.read_text(encoding="utf-8"))["recordings"] if args.heard else []
        heard = {r["recording"]: [(r["heard"], r["text_after"])] if r["heard"] else [] for r in heard}
        ctx = {"args": args, "heard": heard, "user": user, "voice": get_voice(args.provider), "snapshots": snapshots}
        started = perf_counter()
        with mock.patch("blip.ai.service.record_usage", record_usage):
            results, spent = run_all(jobs, ctx)
    finally:
        connection.close()
        connection.creation.destroy_test_db(name, verbosity=0)

    print(f"voice eval: provider {args.provider}, set {args.set}, {len(jobs)} recordings of {len({p['id'] for p, _ in jobs})} phrases, {args.workers} at a time, {perf_counter() - started:.0f} s")
    share = report(results, len(jobs), spent, args)
    write_results(results, share, spent, args, models)
    if args.provider == "fake":
        # Its text model answers everything the same. But every step has to work.
        broken = [r for r in results if r["reason"].startswith(("heard nothing", "error ", "ai/command/"))]
        for r in broken:
            print(f"BROKEN {r['id']}: {r['reason']}")
        print("fake provider: " + ("the runner does not work" if broken else "the runner works, the score is not judged"))
        return 1 if broken else 0
    return 0 if share >= PASS_MARK else 1


if __name__ == "__main__":
    raise SystemExit(main())
