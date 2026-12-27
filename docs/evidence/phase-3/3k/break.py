"""
Breaks one line of 3K at a time, and looks whether the unit tests notice.

    python3 docs/evidence/phase-3/3k/break.py

It changes files of the worktree and puts each back at once. Don't edit meanwhile.
"""

import pathlib
import subprocess
import sys

root = pathlib.Path(__file__).resolve().parents[4]
AUTO = "frontend/src/components/Area/auto/"
AREA = "frontend/src/components/Area/"
APP = "npx vitest run src/components/Area src/commands/areas.test.ts src/map/areas.test.ts src/ai/director.test.ts"
API = 'env=$(../scripts/dev-env.sh 2>/dev/null) && eval "$env" && uv run --locked python manage.py test blip.area blip.security blip.ai.tests.test_checks --parallel --noinput'
MCP = "npx vitest run"
cases = [
    # A ride
    ("a walk counts as a ride", APP, AUTO + "ahead.ts", "SLOWEST_M_PER_S = 3;", "SLOWEST_M_PER_S = 1;"),
    ("a plane counts as a ride", APP, AUTO + "ahead.ts", "FASTEST_M_PER_S = 100;", "FASTEST_M_PER_S = 1000;"),
    ("a turn is no reason to wait", APP, AUTO + "ahead.ts", "STRAIGHT = 45;", "STRAIGHT = 181;"),
    ("a guess after some seconds", APP, AUTO + "ahead.ts", "LEAST_BEHIND_MS = 90_000;", "LEAST_BEHIND_MS = 3_000;"),
    ("20 minutes ahead", APP, AUTO + "ahead.ts", "AHEAD_S = 600;", "AHEAD_S = 1200;"),
    ("only 3 minutes ahead", APP, AUTO + "ahead.ts", "AHEAD_S = 600;", "AHEAD_S = 180;"),
    ("old positions count", APP, AUTO + "ahead.ts", "|| now - fix.at > FRESH_MS", ""),
    ("rough positions count", APP, AUTO + "ahead.ts", "fix.accuracy > ROUGH_M ||", ""),
    ("lost at the date line", APP, AUTO + "ahead.ts", "((last.longitude - first.longitude + 540) % 360) - 180", "last.longitude - first.longitude"),
    ("7 a day", APP, AUTO + "memory.ts", "MOST_A_DAY = 6;", "MOST_A_DAY = 7;"),
    ("the count is never a new one", APP, AUTO + "memory.ts", "ride.date !== today ||", ""),
    ("the switch does nothing", APP, AUTO + "useAutoAreas.ts", "if (isOn && found)", "if (found)"),
    ("saving data does nothing", APP, AUTO + "useAutoAreas.ts", "if (savesData() || !knowsAreas()) return;", "if (!knowsAreas()) return;"),
    ("an old list is trusted", APP, AUTO + "useAutoAreas.ts", "if (savesData() || !knowsAreas()) return;", "if (savesData()) return;"),
    ("what never left is counted", APP, AUTO + "useAutoAreas.ts", 'if (answer === "lost") count(today, -1);', ""),
    ("no rest after a no", APP, AUTO + "useAutoAreas.ts", 'answer === "asked" ? now : Date.now() + PAUSE_MS', "now"),
    # Missions
    ("old missions ask too", APP, AUTO + "useAutoAreas.ts", "if (before && old !== cell", "if (old !== cell"),
    ("a mission asks again and again", APP, AUTO + "useAutoAreas.ts", "if (before && old !== cell", "if (before"),
    ("the old city file is locked", APP, AUTO + "useAutoAreas.ts", "return city !== null && contains(city, point);", "return false;"),
    ("a lost one is never tried again", APP, AUTO + "useAutoAreas.ts", 'isLost ||= (await ask(cell, "map")) === "lost";', 'await ask(cell, "map");'),
    ("another account's missions are new", APP, AUTO + "memory.ts", "subscribeSession(() => remember(() => ({ missions: null })));", ""),
    # What goes again
    ("after 6 days", APP, AUTO + "rules.ts", "60 * DAY_MS", "6 * DAY_MS"),
    ("the home goes", APP, AUTO + "rules.ts", "!is_home &&", ""),
    ("one with a place goes", APP, AUTO + "rules.ts", "!withPlace.has(cell) &&", ""),
    ("one that I asked for goes", APP, AUTO + "rules.ts", "(seen[cell] ?? Infinity) > UNSEEN_MS", "(seen[cell] ?? 0) > UNSEEN_MS"),
    ("it comes back at once", APP, AUTO + "useAutoAreas.ts", 'note([cell], "asked");', ""),
    ("a look from far away counts", APP, AUTO + "useAutoAreas.ts", "LOOKING_ZOOM = 9;", "LOOKING_ZOOM = 5;"),
    ("a question about a big one", APP, AREA + "useKeptAreas.ts", "group.every(cameByItself)", "false"),
    ("a big one on a mobile connection", APP, AREA + "useKeptAreas.ts", "if (isFixed()) await", "await"),
    ("Try again leaves it to Blip", APP, AREA + "AreaPill.tsx", "if (result.ok) wanted(cells);", ""),
    # Names
    ("a city is one cell", APP, "frontend/src/commands/areas.ts", "CITY_M = 12_000;", "CITY_M = 0;"),
    ("more than four cells", APP, "frontend/src/commands/areas.ts", ".slice(0, MOST_CELLS)", ""),
    ("no such city, no mission", APP, "frontend/src/ai/director.ts", "plan.length ? plan : maps", "rest"),
    ("a failed map is not said", APP, "frontend/src/ai/director.ts", "toast.error(result.error.detail ?? failed);", ""),
    # Agents
    ("a key asks by the cell", API, "backend/blip/security/agents.py", '"area-list": Door(),', '"area-list": Door(WRITE),'),
    ("the answer has the area", API, "backend/blip/area/views.py", "return Response(AreaFoundSpec(name=name, address=city.address).model_dump())", "return Response(self.serialize_retrieve(self.get_queryset().first()))"),
    ("near the places of the user", API, "backend/blip/area/views.py", "search(wanted.name, None)", "search(wanted.name, (10.0, 76.3))"),
    ("no neighbours for a key", API, "backend/blip/area/views.py", "CITY_METRES = 12_000", "CITY_METRES = 0"),
    ("a neighbour too many is an error", API, "backend/blip/area/views.py", "if index == 0:", "if True:"),
    ("the AI may not propose it", API, "backend/blip/ai/spec.py", '    unlock_area = "unlock_area"\n', ""),
    ("ask_blip plans it around a saved place", MCP, "mcp/src/ask.ts", 'typeof proposal.args.place_name === "string"', "true"),
    ("one map that failed ends the rest", MCP, "mcp/src/ask.ts", "maps.push(`No map of ${quoted(name)}: ${sentenceFor(error)}`);", "throw error;"),
]
missed = 0
for name, command, file, old, new in cases:
    path = root / file
    text = path.read_text(encoding="utf-8")
    if text.count(old) != 1:
        print(f"NOT FOUND {name}: {text.count(old)} times in {file}", flush=True)
        missed += 1
        continue
    path.write_text(text.replace(old, new), encoding="utf-8")
    try:
        done = subprocess.run(  # noqa: S602 (commands of this file)
            command,
            shell=True,
            cwd=root / file.split("/")[0],
            capture_output=True,
            check=False,
        )
    finally:
        path.write_text(text, encoding="utf-8")
    missed += done.returncode == 0
    print("MISSED " if done.returncode == 0 else "noticed", name, flush=True)
print(f"{len(cases) - missed} of {len(cases)} noticed")
sys.exit(missed > 0)
