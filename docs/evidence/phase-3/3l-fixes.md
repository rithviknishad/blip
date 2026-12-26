# Fixes after the review of 3L: evidence

Branch `p3/3l-fixes`, cut from `p2/base` at `1c5553b`. Machine: macOS, Node 26, Docker up. Date: 2026-12-26.

## What was fixed

| Finding | Now | Test |
|---|---|---|
| High 1: "Finished" for a date on which the mission does not happen | Refused, before anything is sent. For a mission that happens once, the sentence names its date. For a repeating one, it names the next dates. This holds for a plan of `ask_blip` too | `changing.test.ts`: "never counts for a date...", `ask.test.ts`: "never does half" |
| High 2: "Nothing was changed" after a lost answer | It says that a part may be done. It says so too when the answer is an error page without words, or when taking back failed. `ask_blip` gives the plan again, because a repeat of it would not do the rest | "never says that nothing was changed when nobody can know", "says what is left..." |
| High 3: `undo` removed what no agent did, for good | It names what would be lost and needs `confirm: true`. Without an id it takes the newest change of an agent, and `newer` names a later one of somebody else. `ask_blip` with `run: true` takes nothing back | "undo of what no agent did", five tests |
| High 4: the API gave positions, notes and arrivals to a key | It leaves them out itself, see below | `backend/blip/security/tests/test_agents.py`, and `real.mjs` against the real API |
| Medium 5: the plan of `ask_blip` could not be carried out | `would_do` holds calls that the tools take as they stand. New missions are in one call | "plans calls that the tools here take as they stand" |
| Medium 6: "not done twice" without its limit | The 10 minutes are in the instructions, the errors and the skill | "has its limit of 10 minutes..." |
| Medium 7: a status such as 304 stopped the server | It answers 503 and lives on | "lives on when the API answers with a status..." |
| Medium 8: dates after 7 days were not shown | `single_dates` has every coming date with its own times, and the cancelled ones | "shows a date that is weeks away" |
| Medium 9: `get_day` stopped at 60 missions | It shows all of them | "shows a full day whole" |
| Medium 10: a key could sign as the person and change the account | The source is always `agent`. `user/me/` and `area/` are for reading only | `test_every_write_is_by_an_agent`, `test_what_a_key_cant_change_at_all` |
| Medium 11: a repeat that was refused although the first call worked | `save_place` and both deletes look for the first call before anything else | "saves a place once", "of a delete says that it worked" |
| Low: the same words after midnight | It asks which day is meant | "asks which day is meant..." |
| Low: `last_used_at` was rolled back with a refused request | It is written before the request runs, outside of its transaction | `test_a_use_that_failed_is_noted_too` |
| Low: slow requests were cut after 59 and 89 s | After 30 to 33 s | "gives up on slow headers", "... body" |
| Low: `check_repo.py` did not look into `mcp/` | It does | A file with two mistakes, output below |

Each fix was taken out again to see its test fail. The script for that is not in the repo.

## What a key may do and see

All of it is in `backend/blip/security/agents.py`, and `AgentGate` applies it to every request.

- **Routes.** A list says which ones a key opens. Any other answers 403, so a new route is closed until somebody adds it. Closed now: `auth/`, `user/token/`, `voice/`, `ai/brief/`.
- **Answers.** `latitude`, `longitude`, `notes`, `cell` and `file` are null in every answer, wherever they stand in it. Search results are the one exception.
- **Arrivals** are not in the list of events, not in its count, and can't be undone or recorded by a key.
- **The test** walks over every GET route of the URL conf with both kinds of keys, and looks for the positions of the sample world, a note, an arrival and a cell. A second test sees all of them with a sign-in.

## Choices to look at

1. **Null, not a missing field**, so that the shape of an answer stays the same. Null in `notes` says that there are some, and `""` that there are none. `has_notes` needs that.
2. **`source` of a saved place is null too.** "Saved where I was", with the date beside it, says where somebody was and when.
3. **`file` of an area is null too**, because its name holds the cell. The name of an area stays, such as "Harbour city", as names of places do.
4. **A key can't replace notes at all**, also not those that an agent wrote: it can't see whether somebody added to them. It can write some where there are none. Undoing its own note works while nobody has changed it.
5. **The search centre** is the middle of the saved places, as before, and now the API works it out. The app sees no change: without `near` it still searches without a middle.
6. **A date that doesn't fit is refused and not corrected**, so that an agent sees its mistake.
7. **A changed password does not end the keys.** ADR 0027 says so now, and a test holds it. Django also sets the password again by itself when it renews an old hash, so ending keys there would end them for no reason.
8. **The voice and the brief are closed to keys.** No tool uses them, and a voice session hands out a token of the vendor.

## Paid routes and the monthly limit

- **Found:** a key could set the timezone of the account, and the month of the budget starts by that timezone (`backend/blip/ai/usage.py`). Around the end of a month that would have started a new budget up to a day early. It is closed, because `user/me/` is for reading only.
- `ai/command/` is the one paid route that a key opens. It counts for the same budget as the app, and answers 429 at the limit: `test_the_monthly_limit_holds_for_a_key_too`.
- **Not fixed, and not only for keys:** the limit is looked at before a request and the cost is written after it. Requests at the same moment all pass while a little is left, so the sum can go over the limit by what runs at once: 8 threads for each worker, and at most two answers each. This was read in the code and not measured. The fix belongs in `backend/blip/ai/`.

## Files outside the list

| File | Why |
|---|---|
| `backend/config/authentication.py`, `backend/config/settings/base.py` | The key is looked up in the middleware now, and the middleware has a new name |
| `backend/blip/place_search/views.py` | The search centre for a key |
| `docs/adr/0027-agents-over-mcp.md` | The decisions above |

In `test_access_token.py`, one test reads the refusal from the JSON now, because it comes from the middleware, and one patches the clock in its new place. Both check the same as before.

## Not run

- The Docker image of the MCP server. Its Dockerfile did not change, and `check-real.sh` ran the same bundle.
- `ask_blip` with the real AI, which costs money.
- A conversation of a real agent with the changed skill.

## Output

Written by `scripts/evidence.py`.

<!-- run: python3 -I ../3lf-mutate.py -->
### `python3 -I ../3lf-mutate.py`

Exit code **0**, 2026-12-26 23:02, on `b1f4464`.

```text
caught  High 1: a date without a turn: 2 failed, such as never counts for a date on which the mission does not happen
caught  High 2: a lost answer: 3 failed, such as does the rest when the answer was lost in the middle
caught  High 2: an error page of a proxy: 1 failed, such as never says that nothing was changed when nobody can know
caught  High 2: taking back failed: 1 failed, such as never says that nothing was changed when nobody can know
caught  High 2: a plan that stopped: 1 failed, such as says what is left when an answer was lost in the middle
caught  High 3: undo asks first: 4 failed, such as needs a yes
caught  High 3: what came later counts: 2 failed, such as needs a yes when it would change back a change of the person
caught  High 3: undo without an id: 2 failed, such as never takes back a change by itself
caught  High 3: ask_blip takes nothing back: 1 failed, such as never takes back a change by itself
caught  High 4: private fields: 3 failed, such as test_no_route_shows_a_position_a_note_or_an_arrival
caught  High 4: arrivals: 2 failed, such as test_no_filter_finds_an_arrival
caught  High 4: a new route is closed: 3 failed, such as test_a_key_cant_sign_in_sign_out_or_manage_keys
caught  High 4: the middle of the search: 1 failed, such as test_the_search_finds_its_own_middle
caught  High 4: no writing over what is unseen: 1 failed, such as test_a_key_does_not_wipe_what_it_cant_see
caught  High 4: no undoing of what is unseen: 2 failed, such as test_a_key_writes_a_note_where_there_is_none
[...]
caught  Medium 5: a plan as calls: 1 failed, such as plans calls that the tools here take as they stand
caught  Medium 6: the 10 minutes: 1 failed, such as has its limit of 10 minutes in the instructions
caught  Medium 7: an odd status: 1 failed, such as lives on when the API answers with a status that makes no sense
caught  Medium 8: dates further away: 1 failed, such as shows a date that is weeks away
caught  Medium 9: a full day: 1 failed, such as shows a full day whole
caught  Medium 10: the source: 2 failed, such as test_a_key_writes_a_note_where_there_is_none
caught  Medium 10: the account: 1 failed, such as test_what_a_key_cant_change_at_all
caught  Medium 10: the areas: 1 failed, such as test_what_a_key_cant_change_at_all
caught  Medium 11: a place saved again: 1 failed, such as saves a place once
caught  Medium 11: a delete again: 1 failed, such as of a delete says that it worked
caught  Low: over midnight: 1 failed, such as asks which day is meant when the same words come after midnight
caught  Low: run plans again: 1 failed, such as plans calls that the tools here take as they stand
caught  Low: a use that failed: 2 failed, such as test_a_use_that_failed_is_noted_too
caught  Low: slow requests: 2 failed, such as gives up on slow body
29 fixes taken out, 0 missed
```
<!-- end -->

<!-- run: printf 'it.only("x");\n// openai\n' > mcp/tests/planted.test.ts; python3 -I scripts/check_repo.py; rm mcp/tests/planted.test.ts; python3 -I scripts/check_repo.py -->
### `printf 'it.only("x");\n// openai\n' > mcp/tests/planted.test.ts; python3 -I scripts/check_repo.py; rm mcp/tests/planted.test.ts; python3 -I scripts/check_repo.py`

Exit code **0**, 2026-12-26 23:02, on `b1f4464` and changes that are not committed.

```text
mcp/tests/planted.test.ts:1: do not skip a test or run one alone
mcp/tests/planted.test.ts:2: "openai" may only appear in a providers/ folder
check-repo: 1152 files, no problems
```
<!-- end -->

<!-- run: scripts/check-fast.sh mcp -->
### `scripts/check-fast.sh mcp`

Exit code **0**, 2026-12-26 23:02, on `b1f4464` and changes that are not committed.

```text
Checking formatting...
All matched files use Prettier code style!
dist/server.mjs: 2342 kB, 10 libraries

 RUN  v5.1.2 /private/tmp/claude-501/s/229219275173/scratchpad/p3/3lf/mcp


 Test Files  4 passed (4)
      Tests  98 passed (98)
   Start at  23:02:43
   Duration  1.18s (tests 79%, import 17%, transform 4%)

check-fast: mcp passed
```
<!-- end -->

<!-- run: scripts/check-fast.sh backend/blip/security -->
### `scripts/check-fast.sh backend/blip/security`

Exit code **0**, 2026-12-26 23:02, on `b1f4464` and changes that are not committed.

```text
All checks passed!
[...]
Using shuffle seed: 2504530216 (generated)
Found 16 test(s).
System check identified no issues (0 silenced).
........INFO 2026-12-26 17:32:48,055 blip.ai.service AI command answer ready after 0.0 s
........
----------------------------------------------------------------------
Ran 16 tests in 1.467s

OK
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Used shuffle seed: 2504530216 (generated)
check-fast: backend/blip/security passed
```
<!-- end -->

<!-- run: scripts/check-fast.sh backend/blip/users -->
### `scripts/check-fast.sh backend/blip/users`

Exit code **0**, 2026-12-26 23:02, on `b1f4464` and changes that are not committed.

```text
All checks passed!
[...]
Found 33 test(s).
System check identified no issues (0 silenced).
.................................
----------------------------------------------------------------------
Ran 33 tests in 2.220s

OK
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Used shuffle seed: 7053451099 (generated)
check-fast: backend/blip/users passed
```
<!-- end -->

<!-- run: scripts/check-fast.sh backend/blip/world -->
### `scripts/check-fast.sh backend/blip/world`

Exit code **0**, 2026-12-26 23:03, on `b1f4464` and changes that are not committed.

```text
All checks passed!
Ran 119 tests in 13.826s
OK
[...]
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Used shuffle seed: 9973398209 (generated)
check-fast: backend/blip/world passed
```
<!-- end -->

<!-- run: scripts/check-fast.sh backend/blip/place_search -->
### `scripts/check-fast.sh backend/blip/place_search`

Exit code **0**, 2026-12-26 23:03, on `b1f4464` and changes that are not committed.

```text
All checks passed!
[...]
Cloning test database for alias 'default'...
Cloning test database for alias 'default'...
Using shuffle seed: 8784965300 (generated)
Found 35 test(s).
System check identified no issues (0 silenced).
...................................
----------------------------------------------------------------------
Ran 35 tests in 4.906s

OK
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Destroying test database for alias 'default'...
Used shuffle seed: 8784965300 (generated)
check-fast: backend/blip/place_search passed
```
<!-- end -->

<!-- run: make check-mcp -->
### `make check-mcp`

Exit code **0**, 2026-12-26 23:04, on `b1f4464` and changes that are not committed.

```text
 Test Files  4 passed (4)
      Tests  98 passed (98)
OK  a key is made, and shown once: blip_jkdyztkn_...
OK  the agent is in, with protocol 2026-07-28 and 17 tools
OK  get_day: Saturday, objective "Night market run" (Open now, until tomorrow, 1:00 AM). It can be done now, and a main mission comes first.
OK  Added 2 missions. "Paint the door" is locked: Finish "Buy paint" first
[...]
OK  the same call again: Added 2 missions. This is a repeat of a call that worked: nothing was done twice.
OK  Started "Buy paint".
OK  Finished "Buy paint". "Paint the door" was locked and is available
OK  Undone: finishing "Buy paint" (by an agent). "Paint the door" is locked again
OK  the same call twice at the same moment added one mission
OK  Saved "Noodles". The API has its position, and the agent never saw it
OK  the key alone, without the MCP server, gets no position either
OK  without confirm: Nothing was deleted. Ask the person whether to delete "Noodles", and after a clear yes send confirm: true.
OK  Deleted "Noodles". Undone: deleting "Noodles" (by an agent).
OK  ask_blip: Blip's own AI is off on this installation. Work out the changes yourself and use the other tools, such as add_missions and set_days.
OK  a key that is read only: This key may only read. The person can make one that may change things in Blip, under Settings, Agents.
OK  a key can't make, see or end keys, sign in or sign out (403)
OK  an ended key fails at once
OK  no position in 24 answers
OK  no key in the logs of the API and of the MCP server
```
<!-- end -->

<!-- run: make check -->
### `make check`

Exit code **0**, 2026-12-26 23:09, on `cb8df02`.

```text
OK  Undone: finishing "Buy paint" (by an agent). "Paint the door" is locked again
OK  the same call twice at the same moment added one mission
OK  Saved "Noodles". The API has its position, and the agent never saw it
OK  the key alone, without the MCP server, gets no position either
OK  without confirm: Nothing was deleted. Ask the person whether to delete "Noodles", and after a clear yes send confirm: true.
OK  Deleted "Noodles". Undone: deleting "Noodles" (by an agent).
OK  ask_blip: Blip's own AI is off on this installation. Work out the changes yourself and use the other tools, such as add_missions and set_days.
OK  a key that is read only: This key may only read. The person can make one that may change things in Blip, under Settings, Agents.
OK  a key can't make, see or end keys, sign in or sign out (403)
OK  an ended key fails at once
OK  no position in 24 answers
OK  no key in the logs of the API and of the MCP server
  108 passed (3.4m)
All checks passed in 219.3s
  2 passed (1.5m)
[...]
director eval: provider fake, 1 requests and briefs, 6 at a time, 0.1 s


group               right  total  median s  slowest s  tokens in  tokens out    cost $
new-mission             0      1      0.01       0.01        950          10   0.00000

requests right: 0.0%, pass mark 90%
all right: 0 of 1; spent $0.0000 (limit $0.50)
results: evals/director/results/2026-12-26-fake-fake-text.json
fake provider: the runner works, the score is not judged
.........................
----------------------------------------------------------------------
Ran 25 tests in 0.001s

OK
```
<!-- end -->
