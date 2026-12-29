# Director evaluation

One command says how often the real AI gets the requests right, what that costs and how long it takes. Use it before a model or a prompt is changed, so the change is measured, not guessed.

## Run it

```
make eval-director provider=fake                    # no key; proves the runner works, score not judged
make eval-director provider=claude                  # the real provider: costs money (about 5 cents)
make eval-director provider=claude ONLY=new-stamps,ferry-soon
make eval-director provider=claude ARGS="--repeat 3 --workers 6 --limit 0.50"
```

`provider=claude` needs the key in the environment of the backend, as the app does. This directory never reads a key, a `.env` file or a secret. The run is not part of `make check`.

The target builds the snapshots first (`snapshots.ts`, with the app's own `joinWorld` and `buildSnapshot`), then runs `run.py` from `backend/`. The runner calls `blip.ai.service.ask` with the server's prompts, schemas and checks, in a throwaway test database.

Options of `run.py`:

| Option | What it does |
|---|---|
| `--provider fake\|claude` | Which text provider the app uses |
| `--only id,id` | Only these cases |
| `--group requests\|suggest` | Only the requests, or only the cases about side missions. Its results get a file of their own |
| `--repeat n` | Each case n times |
| `--workers n` | Requests at a time (default 6) |
| `--limit 0.50` | Stops before the next request once the estimated cost passes this many dollars (default 0.50). Cases not run count as wrong |
| `--model name` | Sets `BLIP_TEXT_MODEL` for the claude provider |

Exit codes: 0 passed, 1 under 90 % right, or a brief named a mission that is not open, or an offer a place that is closed or too far, 2 a case file is wrong.

The output prints one `FAIL` line for each wrong answer, then one line for each group with right, total, median and slowest seconds, tokens and cost. Each run writes `results/<date>-<provider>-<model>.json` with every answer. Fake runs are git-ignored.

## The cases

- `cases/requests.json`: 68 requests in 15 groups. A case with `"chapter": true` also has the chapter of `docs/contracts/sample-chapter.json` in its world. Each has `id`, `group`, `now` (local time in the sample world's zone), `events`, `extra_missions`, `extra_places`, `earlier`, `text` and `expect`.
- `cases/snapshots.json`: 22 days for the brief. Each has `id`, `now`, `events`, `extra_missions`, `extra_places` and `next`: the missions that are a good choice.

- `cases/suggest.json`, about side missions, graded by `grade_suggest.py`:
  - `asks`: 14 sentences and the `free_minutes` that the director has to answer with. Three are in Malayalam, and five are not about free time at all. 33 more are about a kind of place nearby, or only look like it: they name the `kinds` that `nearby` has to hold, and a `word` such as a dish.
  - `offers`: 16 times 1 to 10 candidates. A candidate with `no` (`closed`, `too_far` or `dull`) must not be offered. The app never sends the first two, so they are traps for the server and the AI. A right answer offers something, starts each title with a verb, and makes nothing up.

Everything is the invented sample world in `docs/contracts/sample-world.json`. Invented places are named like those of that world.

### `expect`

`expect` is data. `commands` is the exact list, in order. Each command has `name` and `args`. The arguments of a command must be exactly those listed: an argument that is not listed must be null or left out. Each value is one of these:

| Value | Matches |
|---|---|
| a plain string, number, `true`/`false` or `null` | the same value; `null` or a missing field |
| `{"any_of": [...]}` | any one of the values in the list |
| `{"contains": "text"}` | a string that has the text, ignoring case |
| `{"absent": true}` | null, empty, or missing |
| `{"mission": "ferry"}` or `{"place": "post"}` | the ID of that key in the sample world or the case's own extras |
| `{"chapter": "festival"}` | the ID of the sample chapter |
| `{"ref_of": 0}` | the `ref` that command 0 of the same answer gave a new mission, place or chapter |

Lists match item by item. `question` and `mission_id` take the same forms. Left out, `question` must be absent, and `mission_id` may only be the mission of one of the commands. A default of the contract that is said out loud, such as `recurrence` once, counts like one that is left out.

`next` in a snapshot case lists the mission keys that are a good choice. The brief is right when its `next_mission_id` is one of them.

## Add a case

1. Add an object to `cases/requests.json` or `cases/snapshots.json`. Use a new `id`, a group from `grade.GROUPS` (for requests), and keys from the sample world.
2. Run `cd frontend && npx tsx ../evals/director/snapshots.ts`, then `make eval-director provider=fake ONLY=<id>`. A bad key or shape stops the run with exit 2 and says what is wrong.
3. Run the grader tests: `python3 -I -m unittest discover -s evals/director -p test_grade.py`.

## Last result

- Fake provider: the runner ran the whole set (61 cases) and exited 0. Its score is not judged. See the section in `docs/evidence/phase-1/1r.md`.
- `claude` with `claude-haiku-5-5`, 2026-12-26, each case twice: 93.6% of the requests right, 43 of 44 briefs, no brief to a mission that is not open. A request takes 2 to 3 s and costs about $0.0006. See `results/`.
- Side missions, `claude` with `claude-haiku-5-5`, 2026-12-27: see `docs/evidence/phase-3/3f.md` and `results/*-suggest.json`.
- Travel, a new prompt for the director, `claude` with `claude-haiku-5-5`, 2026-12-27: 94.6% of the 56 requests right, and all 12 about travel. See `docs/evidence/phase-3/3k.md` and `results/*-travel.json`. Three of the older cases come out right only about half of the time, with the old prompt too: `mixed-bike-service`, `latin-ferry-cancel` and `answer-find-place`.
- Chapters and checklists, a longer prompt for the director, `claude` with `claude-haiku-5-5`, 2026-12-27: 95.6% of the 68 requests right, and all 12 about chapters. The three that failed are the three named above. A request still costs about $0.0006. See `results/*-chapters.json`.
