# A kind of place nearby

What: [ADR 0031](../../adr/0031-places-nearby.md). Date: 2026-12-29. Machine: a Linux server without a graphics card, Node 24, Docker.

The user asked: "what does it take to have answers for like: 'find nearby food spots'?", and then for the way that uses the map they have.

## What was asked, and what shows it

| Asked | Where | Result |
|---|---|---|
| "Find nearby food spots", typed and spoken | `tests/journeys/nearby.spec.ts` on both projects, and `Nearby.test.tsx` | Pass |
| The closest on the map, with their distance | `find.test.ts` | Pass |
| Directions, a mission, and the place in Google Maps | `Nearby.test.tsx`: the mission has its place, and Undo takes both back | Pass |
| Nobody learns where I am | `privacy.test.ts` walks through it and looks at every request | Pass |
| It says what it doesn't know | The card: "The map doesn't know its hours." A dish that no place names: "The map names no biryani places near you" | Pass |
| Any kind, in any language | The real AI, below: 33 sentences, twice each | 66 of 66 |

## Pictures

With the real map of a city centre in place of the small one of the tests.

| Asked | One of them | Spoken |
|---|---|---|
| ![Five pins with numbers, and answers with the same numbers](found.jpg) | ![The card of one, with what is right next to it](card.jpg) | ![The voice panel with the answers](spoken.jpg) |

## What came up

- **The five closest were in one shopping mall.** On the real map the pins lay on each other, and only the "1" could be seen. The map of the tests has one restaurant, so no test would have shown it. Now there is one pin for each spot, and its card names what else is there.
- **"Temples nearby" had no words at first,** so churches and mosques would have come too: they are all `place_of_worship`. The instruction names them now, and the case with a church was added.
- **The documented link to Google Maps goes to another city.** `search/?api=1&query=<name> <position>` opened a place of the same name in Bengaluru for one in Kochi. The form with the position in the path stayed there.
- **The older requests did not get worse:** 66 of 68 right, 97.1%. The two that fail are about calling off a ferry in Malayalam, and failed in earlier runs too.

The questions to the real AI went through the server that has the key, and cost $0.15 in all.

## Not run

- **NOT RUN: a real phone**, and so also whether the link opens the Google Maps app from the home screen (as in ADR 0011).
- **NOT RUN: villages**, where OpenStreetMap knows less.

## Output

Written by `scripts/evidence.py`. The run with the real AI is in `evals/director/results/2026-12-29-claude-claude-haiku-5-5-suggest.json` and `-requests.json`.

<!-- run: npm --prefix frontend test 2>&1 | grep -E "Test Files|Tests|FAIL" -->
### `npm --prefix frontend test 2>&1 | grep -E "Test Files|Tests|FAIL"`

Exit code **0**, 2026-12-29 10:22, on `d67afb2` and changes that are not committed.

```text
 Test Files  121 passed (121)
      Tests  2024 passed (2024)
```
<!-- end -->

<!-- run: npm --prefix mcp test 2>&1 | grep -E "Test Files|Tests|FAIL" -->
### `npm --prefix mcp test 2>&1 | grep -E "Test Files|Tests|FAIL"`

Exit code **0**, 2026-12-29 10:22, on `d67afb2` and changes that are not committed.

```text
 Test Files  7 passed (7)
      Tests  137 passed (137)
```
<!-- end -->

<!-- run: make --no-print-directory -C backend test 2>&1 | grep -E "^Ran|^OK|FAILED" -->
### `make --no-print-directory -C backend test 2>&1 | grep -E "^Ran|^OK|FAILED"`

Exit code **0**, 2026-12-29 10:23, on `d67afb2` and changes that are not committed.

```text
Ran 477 tests in 14.470s
OK
```
<!-- end -->

<!-- run: docker run --rm --init --ipc=host --cpus=3 --user $(id -u) -e CI=1 -e HOME=/tmp -v .:/work -w /work/frontend mcr.microsoft.com/playwright:v1.66.1-noble npx playwright test --trace off nearby.spec side-missions.spec 2>&1 | grep -v npm -->
### `docker run --rm --init --ipc=host --cpus=3 --user $(id -u) -e CI=1 -e HOME=/tmp -v .:/work -w /work/frontend mcr.microsoft.com/playwright:v1.66.1-noble npx playwright test --trace off nearby.spec side-missions.spec 2>&1 | grep -v npm`

Exit code **0**, 2026-12-29 10:27, on `d67afb2` and changes that are not committed.

```text
[...]
  ✓  12 [iphone] › tests/journeys/side-missions.spec.ts:282:1 › with the AI off, a tap asks for my own places (6.9s)
  ✓  13 [desktop] › tests/journeys/nearby.spec.ts:48:1 › typed: the closest on the map with their numbers, and one of them becomes a mission (16.2s)
  ✓  14 [desktop] › tests/journeys/nearby.spec.ts:92:1 › spoken: said, shown, and picked aloud (12.9s)
  ✓  15 [desktop] › tests/journeys/nearby.spec.ts:107:1 › none of that kind: it says so (3.5s)
  ✓  16 [desktop] › tests/journeys/side-missions.spec.ts:71:1 › I ask, see them on the map, add one, and undo (12.0s)
  ✓  17 [desktop] › tests/journeys/side-missions.spec.ts:117:1 › a place of the map is saved with its mission, and both go with one Undo (7.4s)
  ✓  18 [desktop] › tests/journeys/side-missions.spec.ts:139:1 › Not now: it is gone, stays gone after a reload, and isn't offered again (11.7s)
  ✓  19 [desktop] › tests/journeys/side-missions.spec.ts:160:1 › an AI that lies: a place that nobody found is not on the map (4.0s)
  ✓  20 [desktop] › tests/journeys/side-missions.spec.ts:177:1 › spoken: one sentence, and the same marks on the map (6.3s)
  ✓  21 [desktop] › tests/journeys/side-missions.spec.ts:192:1 › by itself: a quiet moment later, one line and the marks, and the map stays where it is (11.8s)
  ✓  22 [desktop] › tests/journeys/side-missions.spec.ts:212:1 › no request says where I am, but the new place that I add (13.3s)
  ✓  23 [desktop] › tests/journeys/side-missions.spec.ts:264:1 › the switch for that stays off, and asking still works (9.0s)
  ✓  24 [desktop] › tests/journeys/side-missions.spec.ts:282:1 › with the AI off, a tap asks for my own places (5.8s)

  24 passed (3.8m)
```
<!-- end -->
