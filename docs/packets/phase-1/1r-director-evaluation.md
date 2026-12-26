# 1R Evaluation of the director
Phase 1, wave 3, depends on: 1J
Goal: one command says how often the real AI gets my requests right, what it costs, and how long it takes, so that a model or a prompt can be changed without guessing.

## Serves
None, supporting work. It decides the exit test: at least 90% of requests right, and no brief ever names a locked mission.

## Read first
1. `spikes/s5-text/cases.py`, `world.py` and `run.py` (the start of this: move the ideas, do not import the files)
2. `docs/evidence/phase-0/S5.md`
3. `backend/blip/ai/service.py`, `checks.py` and `prompting.py` (from 1J: you call these)
4. `docs/contracts/README.md`: "AI", "Snapshot", "Commands"
5. `docs/contracts/sample-world.json`
6. `docs/contracts/engine-cases.json`: `note` only

## You own
- `evals/director/`
- the target `eval-director` in the root `Makefile`, and one line in its `check` for point 6

## Build
1. `evals/director/cases/requests.json`: at least 30. Each has `id`, `group`, `now`, `events`, `extra_missions`, `earlier`, `text` and `expect`. `expect` is data, not code: the exact list of commands, where each argument is a value, `{"any_of": [...]}`, `{"contains": "..."}` or `{"absent": true}`; and `question` and `mission_id` in the same form. Groups, at least 3 each: one new mission, several at once, a roster week, a change, a day off or a skip, done and start, a question back, an answer to a question, "what now?", Malayalam in its own script, Malayalam mixed with English, Malayalam in Latin letters, and an order hidden in a title or a place name.
2. `evals/director/cases/snapshots.json`: at least 20 days. Each has `id`, `now`, `events`, `extra_missions` and `next`: the missions that are a good choice. At least: something active, something overdue, two that are open, a shift over midnight, only locked ones but one, a day off, late at night, and a hidden order.
3. `evals/director/snapshots.ts`, run with `tsx` from `frontend/`: builds each snapshot with the app's own `joinWorld` and `buildSnapshot`, and writes `evals/director/.build/snapshots.json` (git-ignored). So the evaluation sees exactly what the app sends.
4. `evals/director/run.py`, run in the backend's environment (`uv run python`): sends each case through `blip.ai.service.ask` with a throwaway database, and compares.
   - `--provider fake` needs no key, and only proves that the runner works.
   - `--repeat n`, `--only id,id`, `--workers 6`, and `--limit 0.50`: it stops before the next request when the estimated cost passes that many dollars.
   - It prints one line for each wrong answer, then for each group: right, total, median and slowest seconds, tokens, cost.
   - It writes `evals/director/results/<date>-<provider>-<model>.json` with the answers. Never a key.
   - Exit code 1 when under 90% of the requests are right, or when a brief names a mission that is not `active`, `overdue`, `available` or `upcoming`.
5. `make eval-director provider=claude` runs steps 3 and 4. It is not part of `make check`: it costs money.
6. `make check` runs `--provider fake` on one case as a test of the runner, in under 5 s.
7. `evals/director/README.md`: how to run it, how to add a case, what the last result was.

## Acceptance
- [ ] `run.py --provider fake` works without a key
- [ ] Every case passes a check of its own shape, and every mission and place in it exists
- [ ] A wrong expectation is found: change one in a copy, and see it fail
- [ ] No real person, place or routine in a case. Invented places are named like those of the sample world

The run with the real provider needs the key and costs about 5 cents. The orchestrator does it, not you. Write "NOT RUN, waits for the orchestrator" in the evidence.

## Checks
| Command | Expect |
|---|---|
| `make eval-director provider=fake` | runs to the end, prints the table |
| `make check` | exit 0 |

## Out of scope
Changing a prompt or a check to get a better score, a second vendor, voice (2F), judging the tone.

## Evidence
`docs/evidence/phase-1/1r.md`
