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
