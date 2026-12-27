"""
Breaks the way along the roads in one place at a time, and says whether a test notices.

    python3 docs/evidence/phase-3/3g/break.py

Puts every file back. Nothing else may work in this folder meanwhile. A few minutes.
"""

import subprocess
import sys
from pathlib import Path

FRONTEND = Path(__file__).resolve().parents[4] / "frontend"
# File, what stands there, what is put in its place, and what goes wrong then.
BREAKS = [
    (
        "src/map/route/search.ts",
        "if (!oneWay[i]) add(to[i]!, from[i]!, i);",
        "add(to[i]!, from[i]!, i);",
        "one-way streets go both ways",
    ),
    (
        "src/map/route/search.ts",
        "const DETOUR_M = 150;",
        "const DETOUR_M = 5000;",
        "streets across a river count as near",
    ),
    (
        "src/map/route/search.ts",
        "const FAR_M = 300;",
        "const FAR_M = 3000;",
        "a goal far from streets is reached",
    ),
    (
        "src/map/route/search.ts",
        "if (ferry[edge]) continue;",
        "",
        "getting on a ferry in the middle",
    ),
    (
        "src/map/route/search.ts",
        "if (keys[below]! >= key) break;",
        "if (keys[below]! <= key) break;",
        "the heap sorts wrongly",
    ),
    (
        "src/map/route/search.ts",
        "reach[at] = Math.min(reach[at]!, found[there]!);",
        "reach[at] = found[there]!;",
        "parts of the network are wrong",
    ),
    (
        "src/map/route/network.ts",
        "if (level(b) !== aLevel) continue;",
        "",
        "bridges meet the street below",
    ),
    (
        "src/map/route/network.ts",
        "const classOf = (i: number) => (first[i] || last[i] ? 1 : level(i));",
        "const classOf = (_i: number) => 0;",
        "bridges share points with the street below",
    ),
    (
        "src/map/route/network.ts",
        "const NEAR = 12;",
        "const NEAR = 1;",
        "ends of streets are not joined",
    ),
    (
        "src/map/route/network.ts",
        "joinTiles(points,",
        "if (!points) joinTiles(points,",
        "tiles are not joined",
    ),
    (
        "src/map/route/network.ts",
        "if (level(a) !== level(b) || isBefore(a) === isBefore(b)) continue;",
        "",
        "any two cuts are joined",
    ),
    (
        "src/map/route/streets.ts",
        'const back = BACKWARD.has(about.oneway ?? "");',
        "const back = false;",
        "oneway=-1 is ignored",
    ),
    (
        "src/map/route/streets.ts",
        'NOBODY.has(about.access ?? "")',
        "false",
        "private streets are used",
    ),
    (
        "src/map/route/line.ts",
        "Math.abs(there - before) / JUMP",
        "0",
        "the wrong side of a hairpin",
    ),
    (
        "src/map/route/guide.ts",
        "export const OFF_M = 60;",
        "export const OFF_M = 90;",
        "off only after 90 m",
    ),
    (
        "src/map/route/guide.ts",
        "Math.max(next, this.offSince + OFF_MS)",
        "this.offSince + OFF_MS",
        "more often than every 15 s",
    ),
    (
        "src/map/route/guide.ts",
        "Math.max(OFF_M, user.accuracy)",
        "OFF_M",
        "rough positions count",
    ),
    (
        "src/map/route/guide.ts",
        "if (search.signal.aborted) return;",
        "",
        "an old answer comes late",
    ),
    (
        "src/map/route/guide.ts",
        "this.along = on.along;",
        "",
        "where the user was is forgotten",
    ),
    (
        "src/map/route/findWay.ts",
        "(worker as Worker | null)?.terminate();",
        "",
        "the worker is left behind",
    ),
    (
        "src/map/route/findWay.ts",
        'if (!answer && by === "car") answer = await ask("foot");',
        "",
        "no way on foot without one by car",
    ),
    (
        "src/map/route/findWay.ts",
        "for (const width of [BAND, 2 * BAND])",
        "for (const width of [BAND])",
        "no wider band",
    ),
    (
        "src/map/route/findWay.ts",
        "const PATIENCE_MS = 2000;",
        "const PATIENCE_MS = 4000;",
        "waits longer than 2 s",
    ),
    (
        "src/map/route/findWay.ts",
        '< both.size) return "none"',
        '< 0) return "none"',
        "locked ground is not noticed",
    ),
    (
        "src/map/route/layers.ts",
        "share < 1 ? gradient : undefined",
        "undefined",
        "the line does not run",
    ),
    (
        "src/map/nav/Waypoint.tsx",
        "if (prefersStill()) {",
        "if (!map) {",
        "reduced motion is ignored",
    ),
    (
        "src/map/style.ts",
        "const under = names < 0 ? next.layers.length : names;",
        "const under = next.layers.length;",
        "after a new look the line lies over the names",
    ),
    (
        "src/map/route/wayAtom.ts",
        "(drawn?.metres ?? metres)",
        "metres",
        "lists keep the straight distance",
    ),
    (
        "src/map/route/guide.ts",
        "|| !this.mapIsReady",
        "",
        "a straight line before the map is ready",
    ),
    (
        "src/map/route/useGuide.ts",
        "if (ground) guide.mapChanged();",
        "",
        "unlocked ground is not noticed",
    ),
    (
        "src/map/useUnlocked.ts",
        "if (stage && known) setGround({});",
        "if (stage) setGround({});",
        "the ground is told before it is known",
    ),
    (
        "src/map/route/guide.ts",
        "lineOf([lngLat(user), ...between, lngLat(goal)])",
        "lineOf(onStreets ? found : [lngLat(user), lngLat(goal)])",
        "the bits beside the streets are no part of the line",
    ),
    (
        "src/map/route/search.ts",
        "if (!oneWay[first.edge] || first.share === 0)",
        "if (!oneWay[first.edge])",
        "at a corner, only the one-way street is taken",
    ),
    (
        "src/map/route/streets.ts",
        'if (about.is_bridge === "true") bits |= BRIDGE;',
        "if (!about) bits |= BRIDGE;",
        "bridges are not read",
    ),
]


def tests_pass():
    tests = subprocess.run(
        ["npx", "vitest", "run", "src/map"],
        cwd=FRONTEND,
        capture_output=True,
        stdin=subprocess.DEVNULL,
    )
    return tests.returncode == 0


def main():
    # On a busy machine a test may fail for want of time, and that would prove nothing.
    if not tests_pass():
        sys.exit("The tests fail without a break")
    missed = 0
    for name, old, new, what in BREAKS:
        file = FRONTEND / name
        text = file.read_text()
        if old not in text:
            sys.exit(f"{name} has no {old!r}")
        file.write_text(text.replace(old, new, 1))
        try:
            noticed = not tests_pass()
        finally:
            file.write_text(text)
        missed += not noticed
        print("noticed" if noticed else "MISSED ", what, flush=True)
    if not tests_pass():
        sys.exit("The tests fail without a break")
    print(f"{len(BREAKS)} breaks, {missed} missed. Without a break, the tests pass")
    return 1 if missed else 0


if __name__ == "__main__":
    sys.exit(main())
