"""
How often the director is right, what it costs and how long it takes.

Run from backend/, so that the app's own environment is used:
  uv run --locked python ../evals/director/run.py --provider fake
  uv run --locked python ../evals/director/run.py --provider claude --limit 0.50

It sends every case through `blip.ai.service.ask`, with the prompts, the schemas and the
checks of the server, in a throwaway test database that is dropped at the end. The
snapshots come from `snapshots.ts`, which uses the app's own code. Run that first:
  cd frontend && npx tsx ../evals/director/snapshots.ts

Exit codes: 0 passed (or a fake run, which is not scored), 1 under 90 % right, or a brief
named a mission that is not open, or an offer a place that is closed or too far, 2 a case file is wrong or the snapshots are missing.
Secrets are never read here: the provider reads its own key from the environment.
"""

import argparse
import json
import os
import statistics
import sys
import threading
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from decimal import Decimal
from pathlib import Path
from time import perf_counter
from unittest import mock
from uuid import uuid4

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT / "backend"))

import grade  # noqa: E402
import grade_suggest  # noqa: E402

PASS_MARK = 0.90
PROVIDERS = ("fake", "claude")
LOCAL = threading.local()
LOCK = threading.Lock()


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def parse_args(argv):
    p = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    p.add_argument("--provider", required=True, choices=PROVIDERS)
    p.add_argument("--repeat", type=int, default=1, help="how many times each case runs")
    p.add_argument("--only", default="", help="comma-separated case IDs")
    p.add_argument("--group", choices=("all", "requests", "suggest"), default="all", help="requests: without the briefs and the side missions. suggest: only the side missions")
    p.add_argument("--workers", type=int, default=6)
    p.add_argument("--limit", type=float, default=0.50, help="stop before the next request once the estimated cost passes this many dollars")
    p.add_argument("--model", default="", help="sets BLIP_TEXT_MODEL for the claude provider")
    args = p.parse_args(argv)
    if args.repeat < 1 or args.workers < 1 or args.limit <= 0:
        p.error("--repeat, --workers and --limit must be above zero")
    return args


def setup_django(args):
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.test")
    import django

    django.setup()
    from django.conf import settings

    settings.BLIP_TEXT_PROVIDER = args.provider
    if args.model:
        settings.BLIP_TEXT_MODEL = args.model


class Recorder:
    """Wraps the provider the app picks, and keeps what each call used, per thread."""

    def __init__(self, inner):
        self.inner = inner

    def complete(self, system, messages, schema, *, think):
        from blip.ai.providers.errors import UnusableAnswerError

        try:
            result = self.inner.complete(system, messages, schema, think=think)
        except UnusableAnswerError as error:
            LOCAL.usages.append(error.usage)
            raise
        LOCAL.usages.append(result.usage)
        return result


def load_cases(args):
    requests = load_json(HERE / "cases/requests.json")
    snapshots = load_json(HERE / "cases/snapshots.json")
    suggest = load_json(HERE / "cases/suggest.json")
    asks, offers = suggest["asks"], suggest["offers"]
    problems = grade.check_all(requests, snapshots)
    problems += grade_suggest.check_cases(suggest, [c["id"] for c in requests + snapshots])
    built = HERE / ".build/snapshots.json"
    if not built.exists():
        problems.append("evals/director/.build/snapshots.json is missing: run snapshots.ts first")
        built_data = {"requests": {}, "snapshots": {}, "suggest": {}}
    else:
        built_data = load_json(built)
    for case in requests:
        if case["id"] not in built_data["requests"]:
            problems.append(f"{case['id']}: no snapshot built")
    for case in snapshots:
        if case["id"] not in built_data["snapshots"]:
            problems.append(f"{case['id']}: no snapshot built")
    for case in asks + offers:
        if case["id"] not in built_data.get("suggest", {}):
            problems.append(f"{case['id']}: no snapshot built")
    if not problems:
        problems = grade.check_choices(requests, snapshots, built_data)
    if problems:
        print("The case files have problems:", file=sys.stderr)
        for line in problems:
            print(f"  {line}", file=sys.stderr)
        raise SystemExit(2)
    if args.only:
        wanted = set(args.only.split(","))
        known = {c["id"] for c in requests + snapshots + asks + offers}
        unknown = wanted - known
        if unknown:
            print(f"no case named {sorted(unknown)}", file=sys.stderr)
            raise SystemExit(2)
        requests = [c for c in requests if c["id"] in wanted]
        snapshots = [c for c in snapshots if c["id"] in wanted]
        asks = [c for c in asks if c["id"] in wanted]
        offers = [c for c in offers if c["id"] in wanted]
    if args.group == "suggest":
        requests = snapshots = []
    if args.group == "requests":
        snapshots = asks = offers = []
    return requests, snapshots, asks, offers, built_data


def prompts():
    base = ROOT / "backend/blip/ai/prompts"
    return tuple((base / f"{name}.md").read_text(encoding="utf-8") for name in ("command", "brief"))


def ask_command(text, earlier, built, user, command_prompt, schemas):
    from blip.ai.checks import check_command
    from blip.ai.prompting import user_message
    from blip.ai.service import ask
    from blip.ai.spec import AICommandRequestSpec

    spec = AICommandRequestSpec.model_validate(
        {"text": text, "earlier": earlier, "snapshot": built, "source": "text"}
    )
    data = ask(
        user,
        "command",
        command_prompt,
        user_message(spec.snapshot, spec.text, spec.earlier),
        schemas["command"],
        lambda d: check_command(d, spec.snapshot, spec.text),
        think=True,
    )
    return data.model_dump(mode="json")


def run_request(case, built, user, command_prompt, schemas):
    answer = ask_command(case["text"], case["earlier"], built, user, command_prompt, schemas)
    ok, reason = grade.grade_command(answer, case["expect"], case)
    return answer, ok, reason, False


def run_brief(case, built, user, brief_prompt, schemas):
    from blip.ai.checks import check_brief
    from blip.ai.prompting import user_message
    from blip.ai.service import ask
    from blip.ai.spec import SnapshotSpec

    snapshot = SnapshotSpec.model_validate(built)
    data = ask(
        user,
        "brief",
        brief_prompt,
        user_message(snapshot),
        schemas["brief"],
        lambda d: check_brief(d, snapshot),
        think=False,
    )
    answer = data.model_dump(mode="json")
    ok, reason, violation = grade.grade_brief(answer, case["next"], case, built)
    return answer, ok, reason, violation


def run_ask(case, built, user, command_prompt, schemas):
    answer = ask_command(case["text"], [], built, user, command_prompt, schemas)
    ok, reason = grade_suggest.grade_ask(answer, case)
    return answer, ok, reason, False


def run_offer(case, built, user):
    from blip.ai.side_missions import choose
    from blip.ai.spec import AISuggestRequestSpec

    body = {
        "snapshot": built,
        "free_minutes": case["free_minutes"],
        "candidates": grade_suggest.candidates_of(case),
    }
    answer = choose(user, AISuggestRequestSpec.model_validate(body)).model_dump(mode="json")
    ok, reason, violation = grade_suggest.grade_offer(answer, case)
    return answer, ok, reason, violation


def run_job(job, ctx):
    kind, case, built, run = job
    from django.db import connection

    from blip.utils.exceptions import ProviderUnavailableError, SpendingLimitError

    LOCAL.usages = []
    started = perf_counter()
    answer, violation = None, False
    try:
        if kind == "command":
            answer, ok, reason, violation = run_request(case, built, ctx["user"], ctx["command_prompt"], ctx["schemas"])
        elif kind == "ask":
            answer, ok, reason, violation = run_ask(case, built, ctx["user"], ctx["command_prompt"], ctx["schemas"])
        elif kind == "offer":
            answer, ok, reason, violation = run_offer(case, built, ctx["user"])
        else:
            answer, ok, reason, violation = run_brief(case, built, ctx["user"], ctx["brief_prompt"], ctx["schemas"])
    except ProviderUnavailableError:
        ok, reason = False, "no usable answer after two tries (refused or the provider was unavailable)"
    except SpendingLimitError:
        ok, reason = False, "the monthly spending limit of the app was reached"
    except Exception as error:  # a crash is a wrong answer, and the run goes on
        ok, reason = False, f"error {type(error).__name__}"
    finally:
        connection.close()
    seconds = perf_counter() - started
    usages = LOCAL.usages
    return {
        "id": case["id"],
        "kind": kind,
        "group": case.get("group") or ("nearby" if "nearby" in case else None) or {"brief": "briefs", "ask": "free-time", "offer": "side-missions"}[kind],
        "run": run,
        "right": ok,
        "reason": reason,
        "violation": violation,
        "seconds": round(seconds, 3),
        "input_units": sum(u.input_units for u in usages),
        "output_units": sum(u.output_units for u in usages),
        "cost": float(sum((u.cost for u in usages), Decimal(0))),
        "model": usages[-1].model if usages else None,
        "answer": answer,
    }


def run_all(jobs, ctx, args):
    results, spent, stopped = [], Decimal(0), 0
    limit = Decimal(str(args.limit))

    def task(job):
        nonlocal spent, stopped
        with LOCK:
            if spent >= limit:
                stopped += 1
                return None
        result = run_job(job, ctx)
        with LOCK:
            spent += Decimal(str(result["cost"]))
        return result

    with ThreadPoolExecutor(args.workers) as pool:
        for result in pool.map(task, jobs):
            if result is not None:
                results.append(result)
    return results, spent, stopped


def report(results, total_jobs, spent, stopped, args):
    not_run = total_jobs - len(results)
    right = sum(r["right"] for r in results)
    total = total_jobs
    for r in results:
        # The fake provider answers everything the same, so being wrong is no news.
        if not r["right"] and args.provider != "fake":
            print(f"FAIL {r['kind']}/{r['id']} run {r['run']}: {r['reason']}")
    if stopped:
        print(f"STOPPED at the cost limit: {not_run} requests not run")
    groups = defaultdict(list)
    for r in results:
        groups[r["group"]].append(r)
    print()
    print(f"{'group':<18}{'right':>7}{'total':>7}{'median s':>10}{'slowest s':>11}{'tokens in':>11}{'tokens out':>12}{'cost $':>10}")
    rows = {g: groups[g] for g in grade.GROUPS if g in groups}
    rows |= {g: groups[g] for g in ("briefs", "free-time", "nearby", "side-missions") if g in groups}
    for group, items in rows.items():
        seconds = [r["seconds"] for r in items]
        print(
            f"{group:<18}{sum(r['right'] for r in items):>7}{len(items):>7}"
            f"{statistics.median(seconds):>10.2f}{max(seconds):>11.2f}"
            f"{sum(r['input_units'] for r in items) // len(items):>11}"
            f"{sum(r['output_units'] for r in items) // len(items):>12}"
            f"{sum(r['cost'] for r in items) / len(items):>10.5f}"
        )
    # The mark is for requests alone: briefs are easier and would lift it.
    print()
    share = 1.0 if results else 0.0
    for kinds, name in ((("command",), "requests"), (("brief",), "briefs"), (("ask", "offer"), "side missions")):
        these = [r for r in results if r["kind"] in kinds]
        if not these:
            continue
        kind_share = sum(r["right"] for r in these) / len(these)
        print(f"{name} right: {kind_share:.1%}, pass mark {PASS_MARK:.0%}")
        # Each has to pass by itself. The lowest one decides.
        share = min(share, kind_share)
    print(f"all right: {right} of {total}; spent ${float(spent):.4f} (limit ${args.limit:.2f})")
    return share


def write_results(results, share, spent, args, model):
    out_dir = HERE / "results"
    out_dir.mkdir(exist_ok=True)
    name = f"{date.today().isoformat()}-{args.provider}-{model}".replace("/", "-").replace(" ", "-")
    # Not over the results of a run of everything on the same day.
    path = out_dir / f"{name}{'' if args.group == 'all' else f'-{args.group}'}.json"
    summary = {
        "date": date.today().isoformat(),
        "provider": args.provider,
        "model": model,
        "repeat": args.repeat,
        "limit_dollars": args.limit,
        "spent_dollars": float(spent),
        "right": sum(r["right"] for r in results),
        "total": len(results),
        "share_right": round(share, 4),
        "cases": results,
    }
    path.write_text(json.dumps(summary, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return path


def main(argv=None):
    args = parse_args(argv if argv is not None else sys.argv[1:])
    setup_django(args)
    requests, snapshots, asks, offers, built = load_cases(args)

    from django.db import connection

    from blip.ai.schemas import BRIEF_SCHEMA, COMMAND_SCHEMA
    from blip.users.models import User

    command_prompt, brief_prompt = prompts()
    jobs = []
    for run in range(1, args.repeat + 1):
        jobs += [("command", c, built["requests"][c["id"]], run) for c in requests]
        jobs += [("brief", c, built["snapshots"][c["id"]], run) for c in snapshots]
        jobs += [("ask", c, built["suggest"][c["id"]], run) for c in asks]
        jobs += [("offer", c, built["suggest"][c["id"]], run) for c in offers]

    old_name = connection.creation.create_test_db(verbosity=0, autoclobber=True)
    try:
        user = User.objects.create(username=f"director-eval-{uuid4().hex[:12]}", timezone="Asia/Kolkata", is_active=True)
        from blip.ai.providers import get_text_provider

        def recording_provider():
            return Recorder(get_text_provider())

        ctx = {
            "user": user,
            "command_prompt": command_prompt,
            "brief_prompt": brief_prompt,
            "schemas": {"command": COMMAND_SCHEMA, "brief": BRIEF_SCHEMA},
        }
        started = perf_counter()
        with mock.patch("blip.ai.service.get_text_provider", side_effect=recording_provider):
            results, spent, stopped = run_all(jobs, ctx, args)
        print(f"director eval: provider {args.provider}, {len(jobs)} requests and briefs, {args.workers} at a time, {perf_counter() - started:.1f} s")
        print()
        share = report(results, len(jobs), spent, stopped, args)
    finally:
        connection.close()
        connection.creation.destroy_test_db(old_name, verbosity=0)

    models = Counter(r["model"] for r in results if r["model"])
    model = models.most_common(1)[0][0] if models else "none"
    path = write_results(results, share, spent, args, model)
    print(f"results: {path.relative_to(ROOT)}")

    violations = [r for r in results if r["violation"]]
    if violations:
        print(f"{len(violations)} brief(s) named a mission that is not open, or offer(s) a place that is closed or too far")
        return 1
    if args.provider == "fake":
        print("fake provider: the runner works, the score is not judged")
        return 0
    return 0 if share >= PASS_MARK and not stopped else 1


if __name__ == "__main__":
    raise SystemExit(main())
