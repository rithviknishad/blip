# Blip for agents

An MCP server. An agent such as Claude Code uses it to see your day, plan it with you and change it, with the same rules as the app. Why it is built this way: [ADR 0027](../docs/adr/0027-agents-over-mcp.md).

## Connect an agent

1. In Blip, open Settings, Agents, and choose "Add an agent". Switch on "Read only" for one that may look and change nothing.
2. Copy the line for Claude Code, and run it in a terminal:
   ```
   claude mcp add --transport http blip https://<your Blip>/mcp --header "Authorization: Bearer <key>"
   ```

Any other client that speaks MCP over streamable HTTP works too, with the same address and header.

**Or with the plugin**, which also has a skill that teaches the agent how to be a good assistant for your day. Set both variables where you start Claude Code, for example in `~/.zshrc`:

```
export BLIP_URL=https://<your Blip>
export BLIP_TOKEN=<key>
```

Then, in Claude Code:

```
/plugin marketplace add rithviknishad/blip
/plugin install blip@blip
```

Use one of the two ways, or the tools are there twice.

A key opens your missions, places and history, and nothing else: it can't sign in or out, make keys, or change your account. It can ask for the map of a city by its name, but it can't see, remove or move your map areas. End one in the same place, and it stops working at once. A new password does not end it. Don't put a key in a repo or in a conversation.

## Tools

| Tool | What it does |
|---|---|
| `get_day` | The time, the objective and why, and the missions of today by status |
| `list_missions`, `get_mission` | Every mission with its status now, or one with all its details |
| `list_chapters`, `get_chapter` | The trips and other chapters, or one with all its missions and its checklist |
| `list_places`, `search_places` | The place book, and public map data |
| `get_history` | What happened, and by whom |
| `add_missions` | Several at once. One can wait for another in the same call |
| `update_mission`, `set_days` | Change a mission for good, or single dates such as a week's roster |
| `start_mission`, `complete_mission`, `skip_mission` | Say what the person does |
| `add_chapter` | A whole trip in one call: its days, its missions and what to bring |
| `update_chapter`, `move_chapter` | Change a chapter, put it in focus or end it, or move all of it to another first day |
| `tick_items` | Tick what is packed or done, on the checklist of a mission or a chapter |
| `save_place` | Save a result of `search_places`, or change a saved place |
| `unlock_area` | Ask for the map of a city by its name. Only you can remove it |
| `delete_mission`, `delete_chapter`, `delete_place` | Only with `confirm: true` |
| `undo` | Take back a whole call, or one change. With `confirm: true` when it takes away what no agent did, because an undo can't be undone |
| `ask_blip` | Pass the person's words to Blip's own AI. It plans, and does it only with `run: true` |

What an agent can count on:

- Every change answers with the new state and a `batch_id` for `undo`.
- A call is all or nothing. Only when an answer never came can a part of it be done, and then the error says so.
- The same call again within 10 minutes is a repeat, and is not done twice.
- An error is one sentence that says what to do.
- After a change, the alerts on the person's phone follow the new day.

It reads checklists as it reads titles, because it can only change what it can see. What it never gets: positions, notes, and when you arrived somewhere. The API itself leaves them out for a key, so an agent that asks it without this server doesn't get them either. It also can't replace notes that it can't see. Titles, names and addresses are marked as data, because a title could hold words that look like an order.

## Settings

| Variable | Default | What it is |
|---|---|---|
| `BLIP_API_URL` | `http://api:8000` | Where the API is |
| `BLIP_API_HOST` | `blip-api` | The `Host` it sends. It has to be in the API's `DJANGO_ALLOWED_HOSTS` |
| `PORT` | `3000` | Where it listens. `/mcp` is for agents, `/health` for the container |

It has no secrets and stores nothing. The key of the agent goes along to the API, which checks it. The log has the name of each tool, "ok" or "refused", and the time it took.

Put it behind the same address as the app, with HTTPS. It refuses requests from web pages (any `Origin`) and bodies over 512 kB.

## Work on it

```
make -C backend run                                                   the API
npm --prefix mcp ci && npm --prefix mcp run build
BLIP_API_URL=http://127.0.0.1:8000 npm --prefix mcp start             the server, on port 3000
make check-mcp                                                        lint, types, tests, and an agent against the real API
docker build -f mcp/Dockerfile -t blip-mcp .                          the image, from the root of the repo
```

It has no copy of anything from the app. The engine, the snapshot, the words for each status, the command schemas and the dispatcher that sends every change come from `frontend/src/`. One file takes the place of another: `src/query.ts` stands in for the app's `Utils/request/query.ts`, which needs a browser.

It speaks MCP 2026-07-28, and the versions before for older clients.
