# Contracts

These files are frozen after Phase 0. Backend, frontend and the AI adapters are built against them, not against each other.

| File | What it fixes |
|---|---|
| `README.md` | Resource shapes, headers, errors, commands |
| `openapi.json` | Generated from the backend. `make contracts` refreshes it, CI fails if it is stale |
| `commands.schema.json` | JSON Schema of every command. Generated from `frontend/src/commands/schemas.ts` |
| `examples/*.json` | One example response per route. The mock server serves these |
| `sample-world.json` | The invented world used by all tests |
| `engine-cases.json` | What `deriveStatus` must return |
| `alert-message.json` | What a push message holds, and the line that the app makes of it |

## Conventions

- Base path `/api/v1/`, trailing slashes, JSON, `snake_case`.
- `id` is always the `external_id` UUID. Links are sent and returned as UUIDs, never nested objects.
- Times of day are `HH:MM`, local to `user.timezone`. Dates are `YYYY-MM-DD`. Instants are ISO 8601 with an offset.
- Days are ISO numbers: 1 is Monday, 7 is Sunday.
- Lists return `{"count": n, "results": [...]}` with `limit` (default 100, max 500) and `offset`.
- Create returns 200 with the full object. Update returns 200 with the full object. Delete returns 204.
- PATCH changes only the fields that were sent. Sending `null` clears a nullable field. PUT is offered only for `alert/plan/`, which is replaced as a whole.
- Unknown fields are rejected with 400, so a wrong field name from an AI never passes silently.
- An expired or missing token returns 401.

**Errors** always look like this, with status 400, 401, 403, 404, 405, 409, 415, 429, 500, 501 or 503:

```json
{ "errors": [{ "type": "validation_error", "msg": "One plain sentence.", "loc": ["window_end"] }] }
```

`loc` is present only for field errors. Types: `validation_error`, `object_not_found`, `permission_denied`, `not_authenticated`, `cycle`, `already_undone`, `area_limit`, `spending_limit`, `provider_unavailable`, `rate_limited`, `not_implemented`, `server_error`.

`cycle`, `already_undone` and `area_limit` are 409. `rate_limited` and `spending_limit` are 429. `provider_unavailable` is 503, `not_implemented` is 501, `server_error` is 500. A wrong method or content type is a `validation_error` with 405 or 415.

## Command headers

Every request that changes a place, a mission or a chapter sends these. The server writes one Event in the same transaction as the change.

| Header | Value |
|---|---|
| `Blip-Command-Id` | UUID, required. Sending it again returns the first response and changes nothing |
| `Blip-Batch-Id` | UUID, optional. Groups the commands from one sentence so one Undo reverts all |
| `Blip-Source` | `form`, `text`, `voice`, `suggestion`, `map`, `gps` or `agent` (over MCP). Default `form`. For a request with an access token it is always `agent` |
| `Blip-Occurred-At` | Instant, optional. When it happened on the device. Default now |

## Resources

**Place** `{id, name, aliases[], latitude, longitude, arrival_radius_m, category, opening_rules[{days[], open, close}], source, notes, created_date, modified_date}`

- `name` 1 to 120 characters. `aliases` at most 10. `latitude` and `longitude` are numbers with up to 6 decimals.
- `arrival_radius_m` 20 to 1000, default 100. `category` is one of `home`, `work`, `food`, `shop`, `service`, `transport`, `outdoors`, `culture`, `health`, `other` (default).
- `source` is `pin`, `current_location` or `osm`. Create needs `name`, `latitude`, `longitude`, `source`.
- Deleting a place that missions use sets their `place` to null in the same event.

**Mission** `{id, title, kind, place, starts_on, ends_on, due_on, window_start, window_end, recurrence, overrides[], after[], estimate_minutes, notes, chapter, optional, checklist[], created_date, modified_date}`

- `title` 1 to 120 characters. `kind`: `main`, `chore`, `exploration`. Create needs `title`, `kind`, `starts_on`.
- `recurrence` is one of `{type: "once"}` (default), `{type: "daily", every}`, `{type: "weekly", every, days[]}`, `{type: "monthly", every, day_of_month}`, `{type: "roster"}`. `every` is 1 to 52, default 1.
- `overrides[]` is `{date, window_start, window_end, cancelled}`, one per date, sorted. Read only here: change it with `set_days`.
- `due_on` only with `once`, `ends_on` only without it. Neither may be before `starts_on`.
- Changing `recurrence` to `once` removes the per-date times. Undo brings them back.
- `after` is at most 10 mission IDs, same owner, no cycles (409 `cycle`).
- `estimate_minutes` 1 to 1440 or null.
- `chapter` is a chapter ID or null. `optional` (default false) says that the chapter is complete without it, and means nothing outside of one.
- `checklist[]`: see "Checklists".

`POST mission/{id}/set_days/` takes `{"days": [{date, window_start, window_end, cancelled}]}`, 1 to 62 days. It merges by date and returns the mission. A `once` mission returns 400.

`POST mission/{id}/record/` takes `{"verb": "started" | "arrived" | "completed" | "skipped", "occurrence_date": "YYYY-MM-DD"}` and returns the Event.

**Chapter** `{id, title, starts_on, ends_on, focused_at, ended_at, checklist[], created_date, modified_date}` (ADR 0029)

- `title` 1 to 120 characters. Create needs `title` and `starts_on`. `ends_on` is the last day, not before `starts_on`, or null.
- `focused_at` is when the user put it in focus, and `ended_at` when they ended it. Null for neither. Whether it is running or in focus is never sent: `deriveChapters` in `frontend/src/engine/` says so.
- Deleting a chapter sets the `chapter` of its missions to null in the same event.

`POST chapter/{id}/move/` takes `{"days": -366 to 366, "missions": [ids]}` and moves the days of the chapter and of these missions: `starts_on`, `ends_on`, `due_on` and the dates in `overrides`. Weekdays and days of the month stay. The missions have to be in the chapter, at most 200. It returns `{"chapter": {...}, "missions": [...]}`. The app names those that are not finished. Undo gives each its days back, except one that is no longer in the chapter.

**Checklists.** A mission and a chapter have one: `[{id, text, ticked_for}]`, at most 100 items, in the order of the user.

- `text` is 1 to 120 characters. `ticked_for` is a date or null. On a repeating mission, a tick counts only for that `occurrence_date`. Everywhere else, any date counts.
- Create and update take `[{id, text}]`, which replaces the list. An item whose `id` was there keeps its tick.
- `POST mission/{id}/tick/` and `POST chapter/{id}/tick/` take `{"items": [ids], "ticked_for": date or null}`. They touch only these items, and return the mission or the chapter.

**Event** `{id, verb, mission, place, chapter, occurrence_date, occurred_at, source, command_id, batch_id, reverts, created_date}`. `before` and the stored response are never returned. `GET event/` filters by `mission`, `since` (`occurred_at`, the instant itself included) and `verb`, newest first. `for_status=true` returns only what can still change a status: the last 40 days, and everything about `once` missions. The app loads that, not all history. `counted=true` is for adding things up: it leaves out what was undone, gives the oldest first, and adds to each event the `kind` of the mission and whether it is `optional` in a chapter, also of a mission that was deleted since.

`POST event/{id}/undo/` takes `{"scope": "event" | "batch"}` (default `event`) and returns `{"events": [...]}`: the new `undone` events, whose `reverts` names the originals. Undoing an update puts back only the fields that event changed. A batch is undone newest first, all or nothing, and leaves out what was already undone on its own. 409 `already_undone` when nothing is left to undo, or for an `undone` event. 409 `cycle` when old links would now make missions wait for each other.

**User** `GET` and `PATCH user/me/`: `{id, username, timezone}`. Only `timezone` can change.

**Auth** `auth/login/` takes `{username, password}` and returns `{access, refresh}`. `auth/token/refresh/` takes `{refresh}` and returns a new pair. `auth/logout/` ends every session. Access lasts 15 minutes, refresh 90 days and is renewed at each use.

**Place search** `GET place/search_external/?q=&near=lat,lng` returns `{"results": [{name, address, latitude, longitude, category, osm_id}]}`, at most 8. The frontend calls it on submit, never on each key press. `near` is the centre of the map, rounded to one decimal (about 10 km). It is never the user's position. When an access token asks without `near`, the server takes the middle of the saved places.

**Area** `{id, cell, name, state, error, bytes, file, is_home, created_date, modified_date}` (ADR 0025)

- `cell` is a tile of the zoom 10 grid as `10/x/y`, with x and y from 0 to 1023. It is all that the phone ever says about where it looks. No log holds a cell.
- `POST area/` takes `{cell, name}`. `name` is optional, at most 120 characters. A cell that is there already is returned as it is. A `failed` one goes back to `waiting`.
- `POST area/by_name/` takes `{name}`, such as `Lisbon, Portugal`, and is for agents. The server takes the first result of the public map, and asks for the cell of its middle and those that begin within 12 km, at most 4. It returns `{name, address}` of what it found, and never says anything about an area. 404 when nothing is found.
- `state` is `waiting`, `cutting`, `ready` or `failed`. `error` is `source_unavailable`, `too_big` or `no_space`, and null otherwise.
- `file` is the path below `/tiles/`, such as `areas/10-518-352-20261224.pmtiles`. It holds zoom 6 to 15. A newer cut has another name, so a file never changes.
- `PATCH area/{id}/` takes `name` and `is_home`. `DELETE` removes the file too, and answers 400 for a home area.
- 409 `area_limit` when there are too many areas, or no space is left for one more.
- The world, zoom 0 to 5, is `/tiles/world.pmtiles`. It is always there after the first start.
- Areas are not places or missions: they need no command headers, write no event, and cannot be undone.

**Alerts** (ADR 0028)

- `GET` and `PATCH alert/settings/`: `{minutes_before, quiet_from, quiet_to, devices, public_key}`. The first three can change. `minutes_before` is 5, 15 (default) or 30. The quiet hours are 22:00 to 07:00 at first, and the same time twice means never. `devices` is how many browsers show alerts. A browser needs `public_key` to subscribe.
- `PUT alert/plan/` takes `[{mission_id, occurrence_date, kind, at, about}]`, at most 60, and answers with the settings. It is made by `planOf` in `frontend/src/alerts/plan.ts`, and nowhere else. The app sends it when it opens and after a change, at most once a minute, and the MCP server after each change of an agent. Whoever made it with other settings than those in the answer sends it again.
  - `kind` is `starts` (a main mission with a time), `opens` (one that waited for another, with under 2 hours left) or `overdue` (a main mission).
  - `at` is the instant to send it. `about` is what it tells, on the user's clock, as `2026-12-28T06:40`: when it starts, when it closes again, or when it was due.
  - One for each mission, kind and day of `about`. One that was sent is not sent again on that day. A mission that is gone is left out without an error.
- The message is in `alert-message.json`. Before a start or an opening, it also has the first three items that are not ticked, of the mission and of its chapter, and how many there are.
- The program `send_alerts` sends each one at its minute and never more than 10 minutes late, and not after the moment in `about` when it starts or closes. It drops one whose mission was changed, started, finished, skipped or deleted after the plan came.
- `POST alert/subscription/` takes what `PushSubscription.toJSON()` gives, and returns `{id, created_date}`. The same browser again is the same row. Only the push services in `BLIP_PUSH_SERVICES` are taken. The address is never returned or logged. `DELETE alert/subscription/{id}/` ends it. Signing out ends the alerts on every device, until the app is signed in there again.
- `POST alert/subscription/{id}/test/` takes `{mission_id}`, or nothing, and sends one alert to that browser.
- None of these needs command headers, writes an event, or can be undone.

**Access token** `{id, name, prefix, read_only, last_used_at, created_date}` (ADR 0027)

- For agents. `POST user/token/` takes `{name, read_only}` and answers with the same fields and `token`, once. Only its SHA-256 is stored. `DELETE user/token/{id}/` ends it at once.
- It is sent as `Authorization: Bearer blip_...`, like a login. With `read_only`, any method but GET answers 403.
- It opens only the routes in `backend/blip/security/agents.py`, and any other answers 403: places, missions, chapters, events, `place/search_external/`, `ai/command/` and `ai/status/`, for reading only `user/me/`, `POST area/by_name/`, and `PUT alert/plan/`. A new route is closed until it is added there.
- **It never gets what is private.** `latitude`, `longitude` and `source` of a saved place, `notes`, and `cell`, `file`, `created_date` and `modified_date` of an area are null in every answer. A null in `notes` says that there are some, and `""` that there are none. Events with the verb `arrived`, and those that undid one, are not there at all. Results of `place/search_external/` keep their position, because the map is public.
- It can't replace what it can't see. `notes` that are not empty, and the position of a saved place, answer 400 with the field in `loc`. So does undoing such a change, unless an agent made it and nobody changed it since. It can't record `arrived`.
- An answer to a sign-in is not changed by any of this.

**AI**

- `POST ai/command/` takes `{text, earlier, snapshot, source}` and returns `{commands: [{name, args}], reply, question, options[], mission_id, free_minutes, nearby}`.
  - `text` may be in any language. Everything in the answer is in English.
  - `question` is set when it needs one more fact. `commands` is then empty, or holds one `find_place`: the app runs it and offers the results as answers, plus "Drop a pin" and "Nowhere special". Otherwise `options` holds up to 4 short answers.
  - To answer, send the new `text` with `earlier: [{text, question}]`, oldest first, at most 3. Nothing is kept on the server.
  - `mission_id` is the mission that `reply` is about, as in "what now?". The app opens it.
  - `reply` is shown only after the commands worked.
  - `free_minutes` is set when they have time to spare, as in "I have an hour free": the minutes they said, or 0 when they did not say how long. The app then looks for side missions. When it finds some, it shows them on the map together with the mission of `mission_id`, instead of opening that one.
  - `nearby` is set when they look for a kind of place around them, as in "find food nearby": `{what, kinds[], words[]}`. `what` is the kind in plural, `kinds` are values of OpenStreetMap such as `restaurant`, and `words` are what the name or the cuisine has to say, any of them, or none. The app finds the closest in its own map and says what it found, so `reply` is empty (ADR 0031). It is ignored when there are `commands`.
- `POST ai/brief/` takes `{snapshot}` and returns `{headline, next_mission_id, reason, order[]}`. The app does not call it when no mission is `active`, `overdue`, `available`, or `upcoming` today. It shows `director.brief_none` instead.
- `POST ai/suggest/` takes `{snapshot, free_minutes, candidates: [{ref, name, category, distance, open_until}]}` and returns `{suggestions: [{ref, title, reason}]}`, at most 3, the best first. None is an answer too.
  - The app finds the candidates, 1 to 20 of them, and leaves out what is closed or too far for the time. The server looks once more, and the AI never sees what can't fit. `ref` is `c1` to `c99`, made up for this request, because an ID of OpenStreetMap would say where the user is.
  - `distance` is written as in the snapshot. `open_until` is a local minute as in the snapshot, or null when no hours are known.
  - They are offers. The app makes a mission only when the user accepts one, with the source `suggestion`.
- `POST voice/session/` returns `{provider, token, expires_at, max_seconds, options}`.
- `POST voice/speak/` takes `{text}` (at most 400 characters) and returns audio with its content type.
- `GET ai/status/` returns `{text, stt, tts, spent_this_month, monthly_limit}` where the first three are `ready`, `off` or `limit_reached`. Money is in US dollars, as numbers. No vendor names.

**Snapshot**, built only by `frontend/src/ai/snapshot.ts`:

```json
{
  "now": "2026-12-28T06:20", "weekday": "Monday", "timezone": "Asia/Kolkata",
  "missions": [{ "id": "uuid", "title": "", "kind": "main", "status": "upcoming", "reason": null, "waiting_for": [], "starts_at": "2026-12-28T06:40", "ends_at": "2026-12-28T07:10", "unlocks_at": "2026-12-28T06:40", "repeats": "roster", "next_days": [{ "date": "2026-12-28", "start": "06:40", "end": "07:10" }], "place": "Harbour ferry jetty", "distance": "about 2 km", "estimate_minutes": 30, "chapter": null, "optional": false, "checklist": [{ "text": "Ticket", "ticked": false }] }],
  "places": [{ "id": "uuid", "name": "", "aliases": [], "category": "transport", "distance": "about 2 km" }],
  "chapters": [{ "id": "uuid", "title": "", "status": "running", "in_focus": true, "starts_on": "2026-12-28", "ends_on": "2026-12-30", "to_do": 3, "checklist": [] }]
}
```

It never holds coordinates, notes, addresses or anything about past movement. The server rejects a snapshot with an unknown key.

- `next_days` holds the dates of the next 7 days, today included, on which a repeating mission occurs. Empty for `once`.
- An `ends_at` at midnight is written as 23:59 of the day before, or the AI says "until Tuesday" for something due on Monday.
- `distance` is from the user, as "about 700 m" (to 100 m) under 950 m, then "about 2 km" (whole). Null without a position or a place.
- At most 60 missions: first those that occur today or are `overdue`, then by the next date. `done` and `skipped` ones only from today. At most 100 places, nearest first.
- `chapters` holds those that run or are coming, at most 20, the focused one first. `to_do` is how many missions still have to be done in it. A mission has the ID of its chapter in `chapter`.
- A snapshot without `chapters`, `chapter`, `optional` or `checklist` is taken too: an app that was open during an update sends one.

**The server checks every AI answer.** After one failed check it asks once more, with the reason. After the second it answers 503 `provider_unavailable`, and the app falls back to its own line or keeps the user's words.

| Answer | Refused when |
|---|---|
| All | It does not fit the schema. An ID is not in the snapshot, and is not a `ref` made earlier in the same answer. Text has letters outside the Latin script that are not in the snapshot |
| Command | A command acts on a `done` or `skipped` mission (except `undo`, and `tick_items`, which is then for the next turn). `question` is set together with any command but one `find_place`. None of `question`, `reply`, `commands`, `free_minutes` and `nearby` holds anything |
| Brief | `next_mission_id` is not `active`, `overdue`, `available` or `upcoming`. `headline` is over 90 characters or `reason` over 140. A clock time is not in the snapshot. A weekday or "tomorrow" is not the day `next_mission_id` starts or ends |
| Side missions | A `ref` is not one of the candidates, or is there twice. A title does not hold the name of its candidate. A reason is over 110 characters. A clock time or another number is not in the request. A day is named, or what the place is like, such as "quiet" |

`order` in a brief is repaired, not refused: unknown, repeated and finished missions are dropped, and `next_mission_id` moves to the front.

## Commands

`{name, args}`. The dispatcher in `frontend/src/commands/` checks `args`, asks for a yes where needed, adds the headers and calls the route.

| Name | Args | Yes needed when the AI calls it | Route |
|---|---|---|---|
| `create_mission` | `title, kind`, optional `place_id, starts_on, ends_on, due_on, window_start, window_end, recurrence, days, after, estimate_minutes, notes, chapter_id, optional, checklist` | No | POST `mission/`, then `set_days/` if `days` is given |
| `update_mission` | `mission_id` and any of the fields above except `days` | If the batch changes more than one mission | PATCH `mission/{id}/` |
| `set_days` | `mission_id, days[]` | If the batch changes more than one mission | POST `mission/{id}/set_days/` |
| `delete_mission` | `mission_id` | Always | DELETE `mission/{id}/` |
| `create_chapter` | `title`, optional `starts_on, ends_on, checklist, focus: true` | No | POST `chapter/` |
| `update_chapter` | `chapter_id` and any of the fields above, or `ended` | No | PATCH `chapter/{id}/` |
| `move_chapter` | `chapter_id, days` | Always | POST `chapter/{id}/move/`, with its missions that are not finished |
| `delete_chapter` | `chapter_id`, optional `with_missions` | Always | DELETE `mission/{id}/` for each of them if asked, then DELETE `chapter/{id}/` |
| `tick_items` | `mission_id` or `chapter_id`, `items[]`, optional `ticked` | No | POST `mission/{id}/tick/` or `chapter/{id}/tick/` |
| `save_place` | `name`, and one of `use_current_location: true`, `search_result_id` or `place_id` (to edit), optional `aliases, category, opening_rules, arrival_radius_m, notes` | No | POST or PATCH `place/` |
| `delete_place` | `place_id` | Always | DELETE `place/{id}/` |
| `start_navigation` | `mission_id` | No | POST `record/` `started`, then opens directions |
| `complete` | `mission_id`, optional `occurrence_date` | No | POST `record/` |
| `skip` | `mission_id`, optional `occurrence_date` | No | POST `record/` |
| `arrive` | `mission_id`, optional `occurrence_date` | Not for the AI: only the position sends it | POST `record/` |
| `unlock_area` | one of `place_name`, `place_id` or `search_result_id` | No | POST `area/`, for each cell. The app looks the name up: the cell of its middle, and those that begin within 12 km, at most 4 |
| `remove_area` | `area_name` | Always | DELETE `area/{id}/`, for each of its cells |
| `set_home_area` | `area_name` | Always | PATCH `area/{id}/` |
| `undo` | optional `event_id`. Default is the last batch | No | POST `event/{id}/undo/` |
| `find_place` | `query` | Read only | GET `place/search_external/` |
| `list_missions` | optional `kind, status` | Read only | none, answered from the engine |

**A yes covers the whole batch.** As soon as one command needs it, the question shows everything that the batch would change.

**Lists in commands.** `checklist` holds only the texts, and replaces the list. An item that keeps its text keeps its tick. `items` of `tick_items` are texts too, or IDs. The app finds the ID of each.

**Refs.** `create_mission`, `create_chapter` and `save_place` may carry `ref`, from `new-1` to `new-99`. A later command of the same request may use it in `after`, `chapter_id` or `place_id`, so "post the parcel, then see the gallery" works in one go. The dispatcher puts the real ID in its place, and the API never sees a ref.

If `occurrence_date` is left out, the dispatcher fills it from the engine. Coordinates are never an argument: the form and the pin drop call `save_place` with a `position` that is marked as not allowed for AI, and it is left out of `commands.schema.json`.

**Areas in commands.** The AI knows names only. The app itself sends `unlock_area` with `cells` (1 to 4, and `place_name` for what to call them), and the other two with `area_id`. Those are marked as not allowed for AI too. The three go straight to the API: they have no command headers, are not kept for later without a connection, and have no undo. Cells of one name that touch are one area. The first area ever unlocked becomes the home area.
