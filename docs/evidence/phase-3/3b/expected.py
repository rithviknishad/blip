"""
Works out which cells the two tracks of 3A must give, without the code of the app:

    python3 docs/evidence/phase-3/3b/expected.py

It follows the words of the packets only. 3A: a position counts when it is at most 30
seconds old, good to less than 60 m, and no jump, which is more than 70 m a second from
the last good one. 3B: and only at under 40 m a second. Every cell of the zoom 18 grid
that is within 40 m of such a position is visited. The distance to a cell is taken in
small steps along its border, on a ball, so it is slow and plain on purpose.

Writes frontend/src/map/visited/expectedCells.json, which the tests compare with.
"""

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
TRACKS = ROOT / "frontend/tests/fixtures/tracks"
OUT = ROOT / "frontend/src/map/visited/expectedCells.json"
N = 2**18


def metres(a, b):
    lat1, lng1, lat2, lng2 = map(math.radians, (*a, *b))
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    )
    return 2 * 6_371_000 * math.asin(math.sqrt(h))


def tile(lat, lng):
    """The usual formula for the tile of a spot."""
    r = math.radians(lat)
    y = (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2
    return int((lng + 180) / 360 * N), int(y * N)


def corner(x, y):
    return (
        math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / N)))),
        x / N * 360 - 180,
    )


def distance_to_tile(spot, x, y):
    if tile(*spot) == (x, y):
        return 0
    north, west = corner(x, y)
    south, east = corner(x + 1, y + 1)
    steps = [i / 200 for i in range(201)]
    border = [
        *((north, west + (east - west) * s) for s in steps),
        *((south, west + (east - west) * s) for s in steps),
        *((north + (south - north) * s, west) for s in steps),
        *((north + (south - north) * s, east) for s in steps),
    ]
    return min(metres(spot, p) for p in border)


def cells(fixes):
    last = None  # the last good position: second, spot
    found = set()
    for second, lat, lng, accuracy in fixes:
        if accuracy >= 60:
            continue
        spot = (lat, lng)
        if last and second - last[0] <= 30:
            far, time = metres(last[1], spot), second - last[0]
            if far > 70 * time:
                continue  # a jump: it is measured from the same good one again
            if far < 40 * time:
                x, y = tile(*spot)
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        if distance_to_tile(spot, x + dx, y + dy) <= 40:
                            found.add(f"18/{x + dx}/{y + dy}")
        last = (second, spot)
    return sorted(found)


expected = {}
for name in ("walk", "ride"):
    fixes = json.loads((TRACKS / f"{name}.json").read_text())["fixes"]
    expected[name] = cells(fixes)
    # The journey in the browser plays every third second only.
    expected[f"{name}_every_third"] = cells([f for f in fixes if f[0] % 3 == 0])
OUT.write_text(json.dumps(expected, indent=2) + "\n")
print({name: len(found) for name, found in expected.items()})
