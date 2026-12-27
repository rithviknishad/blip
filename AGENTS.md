# Blip

A map app that makes real life feel like opening the map in GTA 6, run by AI. One user.

**Read `docs/RULES.md` first.** It has the two goals, the rules, the frozen files and the checks. `docs/STATUS.md` says what is done and what is next. `BUILD.md` is the whole plan, and you only need it to run a phase.

| Folder | What is in it | Follows |
|---|---|---|
| `backend/` | Django API: places, missions, events, AI and voice adapters | `ohcnetwork/care` |
| `frontend/` | React app: map, HUD, commands, mission engine | `ohcnetwork/care_fe` |
| `mcp/`, `plugin/` | The MCP server for agents, and the plugin for Claude Code. It uses the engine and the commands of `frontend/src/` | |
| `deploy/` | Docker Compose, Kubernetes, and the guide for both | |
| `docs/contracts/` | API, commands, sample world, engine cases | Frozen |
| `docs/design/` | Prototype, mockups, wording, tokens, map styles | Frozen |
| `docs/adr/` | Decisions and why | |
| `docs/evidence/` | Proof that things work | |
| `spikes/` | Throwaway experiments. The app never imports from here | |

## Commands

| Command | What it does |
|---|---|
| `make check` | Lint, types, tests, contracts, browser tests, and one browser journey on the real API |
| `make check-fast path=<folder>` | One area |
| `make check-mcp` | The MCP server, and an agent on the real API. Run it when you change the engine or the commands |
| `make contracts` | Rewrites the generated files in `docs/contracts/` |
| `make -C backend run` | API on port 8000, with this worktree's own Postgres and Redis |
| `npm --prefix frontend run dev:mock` | App with a mock server and no backend |
| `scripts/dev-env.sh` | Starts this worktree's Postgres and Redis and prints how to reach them |

## Easy to get wrong

- The word "status" is never a column. `frontend/src/engine/` works it out.
- A write needs the command headers. Go through `frontend/src/commands/`, never `fetch`.
- Times of day have no zone. They are local to `user.timezone`.
- A window that ends before it starts ends on the next day.
- Which chapter is in focus, and what steps back for it, is decided only in `frontend/src/engine/chapters.ts`.
- The AI never sees coordinates. Neither do logs.
- Text goes in `frontend/public/locale/en/<feature>.json`, using the wording in `docs/design/messages.en.json`.
- Everything on screen is in English, even when I speak Malayalam (ADR 0018).
- Tests use the sample world. Never put a real person's place, name or routine in the repo.
