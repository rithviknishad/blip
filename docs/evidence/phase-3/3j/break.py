"""
Breaks one line of 3J at a time, and looks whether the unit tests notice.

    python3 docs/evidence/phase-3/3j/break.py

It changes files of the worktree and puts each back at once. Don't edit meanwhile.
"""

import pathlib
import subprocess
import sys

root = pathlib.Path(__file__).resolve().parents[4] / "frontend"
A = "src/components/Area/"
cases = [
    ("offer at any zoom", A + "sight.ts", "if (zoom < CLOSE_ENOUGH) return null;", ""),
    (
        "offer when little is locked",
        A + "sight.ts",
        "locked.length > spots.length / 2",
        "locked.length > 0",
    ),
    (
        "a neighbour counts too early",
        A + "sight.ts",
        "const BIG = 1 / 4;",
        "const BIG = 1 / 8;",
    ),
    (
        "the sky counts as ground",
        A + "sight.ts",
        "const HAZE = 82;",
        "const HAZE = 182;",
    ),
    (
        "old city file is ignored",
        A + "AreaPill.tsx",
        "sayAbout(sight, areas, city)",
        "sayAbout(sight, areas, null)",
    ),
    (
        "a refusal stays for other ground",
        A + "AreaPill.tsx",
        "tap?.on === cells.join() ? tap : null",
        "tap",
    ),
    (
        "unlocked is said before the streets are there",
        A + "useOpening.ts",
        "setIsOpen(false);",
        "setIsOpen(true);",
    ),
    (
        "no limit for a quiet download",
        A + "useKeptAreas.ts",
        "sizeOf(fresh) > QUIET_BYTES",
        "sizeOf(fresh) > 1e12",
    ),
    (
        "deleted storage is loaded silently",
        A + "useKeptAreas.ts",
        "else plan.lost.push(area);",
        "else newer.push(area);",
    ),
    (
        "a removed area stays on the device",
        A + "useKeptAreas.ts",
        "now === undefined || (now && now",
        "(now && now",
    ),
    (
        "removed and unlocked again counts as lost",
        A + "useKeptAreas.ts",
        "|| (onItsWay.has(cell) && !cellsHere.has(cell))",
        "",
    ),
    (
        "no question before a big area",
        A + "useKeptAreas.ts",
        "plan.ask : plan.load",
        "plan.load : plan.load",
    ),
    (
        "the home can be removed in the list",
        A + "AreasSheet.tsx",
        "{!isHome && (",
        "{(isHome || !isHome) && (",
    ),
    (
        "nothing in the way of a truncated file",
        "src/map/keptFile.ts",
        "if (await isWhole(await keptFile(url))) return true;",
        "return true;",
    ),
    (
        "a part is one byte short",
        "src/map/keptFile.ts",
        "file.slice(start, end + 1)",
        "file.slice(start, end)",
    ),
    (
        "full storage is not looked at",
        "src/lib/keptAreas.ts",
        'if (!(await hasRoom(sizes))) return "no_room";',
        "",
    ),
    (
        "persist is never asked for",
        "src/lib/keptAreas.ts",
        "if (isFirst) await navigator",
        "if (false) await navigator",
    ),
    (
        "pieces stay after a removal",
        "src/lib/keptAreas.ts",
        "await (await openFiles())?.delete(folder() + file);\n  await dropPieces(file);",
        "await (await openFiles())?.delete(folder() + file);",
    ),
    (
        "no home for the first area",
        "src/commands/areas.ts",
        "if (isFirst) {",
        "if (false as boolean) {",
    ),
    (
        "the old home stays home",
        "src/commands/areas.ts",
        "if (old.is_home && !group.includes(old))",
        "if (false as boolean)",
    ),
    (
        "only one cell is removed",
        "src/commands/areas.ts",
        "for (const { id } of group) {\n    try",
        "for (const { id } of group.slice(0, 1)) {\n    try",
    ),
    (
        "the AI may give cells",
        "src/commands/schemas.ts",
        ".max(4).optional().meta({ ai: false }),",
        ".max(4).optional(),",
    ),
    (
        "the AI moves the home without a yes",
        "src/commands/policy.ts",
        'set_home_area: "if_ai"',
        'set_home_area: "never"',
    ),
    (
        "the search says where the map looks",
        "src/commands/areas.ts",
        "queryParams: { q: name }",
        'queryParams: { q: name, near: "1.0,2.0" }',
    ),
]
missed = 0
for name, file, old, new in cases:
    path = root / file
    text = path.read_text()
    if text.count(old) < 1:
        print("NOT FOUND", name)
        missed += 1
        continue
    try:
        path.write_text(text.replace(old, new, 1))
        r = subprocess.run(
            [
                "npx",
                "vitest",
                "run",
                "src/components/Area",
                "src/commands",
                "src/lib/keptAreas.test.ts",
                "src/map/keptFile.test.ts",
                "src/contracts.test.ts",
            ],
            cwd=root,
            capture_output=True,
            text=True,
        )
    finally:
        path.write_text(text)
    ok = r.returncode != 0
    missed += not ok
    print("noticed" if ok else "MISSED ", name, flush=True)
print(f"{len(cases) - missed} of {len(cases)} noticed")
sys.exit(missed > 0)
