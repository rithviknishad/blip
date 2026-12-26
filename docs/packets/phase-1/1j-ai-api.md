# 1J AI routes
Phase 1, wave 1, depends on: nothing
Goal: `ai/command/`, `ai/brief/` and `ai/status/` work, with checked answers, a spending limit, and a real provider beside the fake one.

## Serves
| Moment | What the AI does |
|---|---|
| I open the app | One or two sentences on what is next and why, shown on the HUD |
| I have something to do | I type or say it in my own words, in English, or in spoken Malayalam or a mix. It becomes a mission on the map, written in English |
| I say several things at once | "Post the parcel, then the gallery, and move the ferry to 7:15 on Friday" becomes three commands |
| My week changes | "Monday 6:40, Tuesday off, Wednesday to Friday 2 pm" sets each day of a roster in one go, with one Undo |
| I ask "what now?" | It picks one available mission and gives the reason |

## Read first
1. `docs/contracts/README.md`: "Errors", "AI", "Snapshot", and the table under "The server checks every AI answer"
2. `backend/blip/ai/spec.py` (frozen) and `backend/blip/ai/views.py` (the stubs)
3. `backend/blip/ai/providers/base.py`, `fake.py`, `__init__.py`, and `backend/blip/utils/providers.py`
4. `backend/blip/ai/models.py` (frozen)
5. `backend/blip/ai/prompts/command.md` and `brief.md` (frozen: they passed S5)
6. `spikes/s5-text/run.py`: the request that passed S5. Do not import it
7. `docs/evidence/phase-0/S5.md`
8. `backend/blip/ai/tests/test_ai.py`

## You own
`backend/blip/ai/`, except `spec.py`, `models.py`, `migrations/`, `prompts/`, `commands.schema.json` and `providers/base.py`

## Build
1. `schemas.py`. Read `commands.schema.json` (next to it) once. Export `COMMAND_SCHEMA`: an object with `commands` (array of `{"oneOf": [...]}` from the file), `reply` (string), `question` (string or null), `options` (array of strings), `mission_id` (uuid or null), all required, no other keys, with the file's `$defs`. Export `BRIEF_SCHEMA` = `AIBriefReadSpec.model_json_schema()`.
2. `checks.py`. `class Refused(Exception)` holds one sentence for the model. Two functions, `check_command(data, snapshot, text) -> AICommandReadSpec` and `check_brief(data, snapshot) -> AIBriefReadSpec`, raise it. They do every row of the contract's table:
   - Shape: `jsonschema.Draft202012Validator(COMMAND_SCHEMA, format_checker=...)`, then the spec.
   - IDs: every `mission_id`, `place_id` and entry of `after` is in the snapshot, or is the `ref` of an earlier command.
   - Script: every letter (`str.isalpha`) in any text of the answer has `LATIN` in `unicodedata.name`, unless that whole word is in the snapshot.
   - Clock times in a brief: `\b\d{1,2}(:\d{2})?\s?(AM|PM)\b` and `\b\d{1,2}:\d{2}\b`. Each one is a time of day in the snapshot, in 12-hour or 24-hour form.
   - Days in a brief: a weekday name or "tomorrow" must be the day `next_mission_id` starts or ends.
   - `order` is repaired, not refused.
3. `prompting.py`: `user_message(snapshot, text=None, earlier=())` returns these blocks, joined by an empty line, exactly like `body()` in the spike: `<snapshot>` (compact JSON, `ensure_ascii=False`), `<calendar>` (14 lines from today: `Monday 2026-12-28 (today)`, then `(tomorrow)`), `<earlier>` (JSON, only if there is any), `<request>` (only with a text). Replace `<` with `\u003c` inside the JSON blocks.
4. `usage.py`:
   - `spent_this_month(user) -> Decimal`: the sum of `estimated_cost` since the first of the month in `user.timezone`.
   - `check_limit(user)` raises `SpendingLimitError` when that is at or over `settings.BLIP_MONTHLY_LIMIT`.
   - `record_usage(user, kind, usage, started_at)` saves an `AIUsage`. Packet 2A uses all three.
5. `service.py`: `ask(user, kind, system, message, schema, check, think)`:
   - `check_limit`, call the provider, `record_usage` (also when the answer is refused), run `check`.
   - On `Refused`: once more, with the messages `user`, `assistant` (the refused JSON), `user` ("That answer was refused: <reason> Answer again."). A second refusal raises `ProviderUnavailableError`.
   - `kind` is `command` (with `think=True`) or `brief` (with `think=False`).
   - Log only the kind, the reason without any quoted text, and the seconds. Never the message, the answer or a title.
6. `views.py`: remove `StubMixin` from all three. Keep `extend_schema`. Validate the request spec, call the service, return `model_dump(mode="json")`.
   - When `BLIP_TEXT_PROVIDER` is `off`, command and brief raise `ProviderUnavailableError`.
   - Brief without any mission that is `active`, `overdue`, `available` or `upcoming`: `InvalidFieldError("Nothing is left to choose.", loc=["snapshot"])`.
   - Status: for each of the three provider settings, `off` when the name is `off`, else `limit_reached` when the month is spent, else `ready`. Money as floats.
7. `providers/claude.py`: `ClaudeTextProvider`, registered as `claude`.
   - Client: `anthropic.Anthropic(api_key=os.environ.get("ANTHROPIC_API_KEY", ""), timeout=20, max_retries=1)`, made on first use.
   - Request: `model = settings.BLIP_TEXT_MODEL or "claude-haiku-5-5"`, `max_tokens=6000`, `output_config={"effort": "low"}`, the system prompt as one text block with `cache_control: {"type": "ephemeral"}`, and one tool `answer` whose `input_schema` is `schema`. No `strict`, no `output_config.format`: the vendor refuses our schema there (S5).
   - `think=True`: `tool_choice={"type": "auto"}`, and add to the system prompt "Answer only by calling the `answer` tool, once." `think=False`: `tool_choice={"type": "tool", "name": "answer"}`.
   - Read the block of type `tool_use`. If `stop_reason` is not `tool_use`, or there is no such block, or `anthropic.APIError` is raised: `ProviderUnavailableError`.
   - `Usage`: input units are input, cache write and cache read tokens together. `cost`, in dollars per million: input 0.10, cache write 0.125, cache read 0.01, output 0.50. Put these numbers in one dict by model name; an unknown model costs 0 and logs a warning once.
8. `providers/fake.py` stays. Add `providers/scripted.py`: `ScriptedTextProvider(answers)` returns the given answers in order and remembers what it was asked. Only tests use it, so do not register it.

## Acceptance
- [ ] Tests use only the fake and the scripted provider. A test with a patched `anthropic.Anthropic` covers `claude.py`: the request for `think` true and false, the cost, and each way to fail
- [ ] One test for each row of the contract's table, for both kinds, and each has a neighbour that passes
- [ ] A refused answer is asked again once, with the reason. Two refusals give 503. Both calls are in `AIUsage`
- [ ] At the limit both routes give 429 `spending_limit`, and the provider is not called. A user in another timezone starts a new month at their own midnight
- [ ] `assertLogs` shows that no title, text or place name is logged
- [ ] A snapshot with `latitude` gives 400

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=backend/blip/ai` | exit 0 |
| `make contracts && git diff --exit-code docs/contracts` | exit 0 |
| `make check` | exit 0 |

## Out of scope
Calling the real service, keys, changing a prompt, conversation memory on the server, streaming, a second vendor.

## Evidence
`docs/evidence/phase-1/1j.md`
