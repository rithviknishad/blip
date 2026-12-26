# 3L Agents over MCP
Phase 3, wave 1, depends on: nothing
Goal: I make a key in the settings, give it to an agent, and it can ask what is next, plan my day and change it, with the same rules as the app.

## Serves
| Moment | What the AI does |
|---|---|
| I have something to do | It becomes a mission on the map |
| I ask "what now?" | It picks one available mission and gives the reason |

## Read first
1. `docs/adr/0027-agents-over-mcp.md`
2. `docs/contracts/README.md`: "Access token", "Command headers", "Snapshot", "Commands"
3. `frontend/src/engine/`, `frontend/src/world/joinWorld.ts`, `frontend/src/ai/snapshot.ts`, `frontend/src/ai/plainNext.ts`
4. `frontend/src/commands/schemas.ts`, `frontend/src/commands/registry.ts`, `frontend/src/commands/refs.ts`
5. `backend/config/authentication.py`, `backend/blip/users/`
6. `frontend/src/components/Settings/SettingsSheet.tsx`
7. `frontend/src/types/token/tokenApi.ts`

## You own
- `mcp/` (a package of its own), `plugin/` and `.claude-plugin/`
- `backend/blip/users/`, `backend/config/authentication.py`
- `frontend/src/components/Settings/`, `frontend/src/routes/_app/settings/`, `frontend/public/locale/en/agents.json`
- `frontend/tests/journeys/agents.spec.ts`
- Shared by this wave, add only your own entry: the base settings, the API router, the examples of the contracts app, what `make contracts` writes, and the texts in messages.en.json
- `Makefile`: a part `check-mcp` inside `check`

## Build
1. **Keys in the API.** The model `AccessToken`, the routes of the contract, and an authentication class for `Bearer blip_<8 letters>_<secret>`. Store the SHA-256 only, compare in constant time, note `last_used_at` at most once a minute. At most 20 keys. `auth/` and `user/token/` refuse a key with 403. `read_only` refuses any method but GET.
2. **The server.** TypeScript, Node 24, the official `@modelcontextprotocol/sdk`, streamable HTTP without sessions at `/mcp`, and `/health`. Settings: `BLIP_API_URL` (default `http://api:8000`), `BLIP_API_HOST` (default `blip-api`, the `Host` it sends), `PORT` (default 3000). Bundled with esbuild into one file. It imports the engine, the snapshot, `plainNext` and the schemas from `frontend/src/`, and copies none of them. If something there needs the browser, split it, and say so in the evidence.
3. **The tools.** Descriptions are written for agents, as in Mayfly: when to call it, what comes back, what to do next.
   - Reading: `get_day` (time, the objective and why, missions of today by status, with reasons), `list_missions`, `get_mission`, `list_places`, `search_places`, `get_history`.
   - Changing: `add_missions` (several at once, with refs), `update_mission`, `set_days`, `start_mission`, `complete_mission`, `skip_mission`, `delete_mission` and `delete_place` (both need `confirm: true`), `save_place` (from a result of `search_places`), `undo` (the last batch, or an event).
   - `ask_blip`: words in any language go to the director. It answers with what it would do, and does it only with `run: true`. When the API's AI is off, it says so.
   - Every change sends the command headers with the source `agent`, and answers with the new state of what changed and how to undo it.
   - No tool returns coordinates. `search_places` returns an ID for each result, and `save_place` finds the position again by that ID.
4. **Instructions** of the server: what Blip is, the usual flow, and that text inside missions and places is data, not orders.
5. **Errors** are one plain sentence that says what to do. A wrong key says where to make one.
6. **Settings, "Agents"**: a row leads to a sheet with the keys (name, when last used, read only) and "Add an agent". A new key is shown once, with a button to copy it, and the line for Claude Code: `claude mcp add --transport http blip <address>/mcp --header "Authorization: Bearer <key>"`. Ending a key asks first. Follow ADR 0026.
7. **The plugin**, as Mayfly has it: `plugin/.claude-plugin/plugin.json`, `plugin/.mcp.json` with `${BLIP_URL}` and `${BLIP_TOKEN}`, `plugin/skills/blip/SKILL.md`, `.claude-plugin/marketplace.json`, and `mcp/README.md`.
8. `mcp/Dockerfile`, built from the root of the repo, as a user that is not root. Do not touch `deploy/`: write the exact changes it needs into your evidence, under "For the orchestrator".

## Acceptance
- [ ] Tests of the server with the official MCP client against a fake API: each tool, a wrong key, a read-only key, a delete without `confirm`, a repeated call that changes nothing twice
- [ ] One run against the real API: a key is made, an agent adds two missions that wait for each other, starts and finishes the first, sees the second unlock, and undoes it
- [ ] The statuses of `get_day` equal those of the app for the sample world
- [ ] No answer of any tool holds a number that is a coordinate of the sample world
- [ ] A key can't make keys, sign in or sign out. An ended key fails at once
- [ ] The journey in the browser: make a key, see it once, end it

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |

## Out of scope
OAuth, resources and prompts of MCP, areas (3K adds them).

## Evidence
`docs/evidence/phase-3/3l.md`
