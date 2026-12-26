# 3D Changes without a connection
Phase 3, wave 1, depends on: nothing
Goal: what I change underground is on the map at once, and reaches the server once and in order when the connection is back.

## Serves
None, supporting work. It takes away "Changes need a connection".

## Read first
1. `frontend/src/commands/outbox/` and `frontend/src/commands/types.ts`
2. `frontend/src/commands/dispatch.ts`, `frontend/src/commands/registry.ts`
3. `docs/contracts/README.md`: "Command headers" and "Event"
4. `docs/adr/0006-one-command-layer.md` and `docs/adr/0008-append-only-events.md`
5. `frontend/src/Utils/request/queryClient.ts`, `frontend/src/Utils/request/session.ts`
6. `frontend/src/Utils/request/connectivity.ts`

## You own
- `frontend/src/commands/outbox/`
- `frontend/src/commands/dispatch.ts` and `frontend/src/commands/registry.ts`, for what a waiting change does to the saved data
- Every place that disables a button because of `useOnline`, only that condition
- `frontend/public/locale/en/common.json`, for new texts
- Shared by this wave, add only your own entry: the texts in messages.en.json
- `frontend/tests/journeys/outbox.spec.ts`

## Build
1. Offline, or when the server is out of reach, a write goes into a queue in IndexedDB with its command ID, batch ID, source and `Blip-Occurred-At`. The saved lists change at once, as if the server had answered, with IDs made on the device.
2. When the connection is back, the queue is sent in order, one at a time. The same command ID makes a repeat harmless. Two open tabs send it once (`navigator.locks`).
3. A refusal by the server (400, 404, 409): the change is taken back on the screen, later changes that need it are dropped too, and one notice says what was lost, in words. Never silently.
4. 401: wait for the sign-in, keep the queue. 500 and 503: try again, with a growing pause of at most a minute.
5. Undo of a waiting change removes it from the queue. Undo of a sent one waits in the queue itself.
6. What can't wait says so: asking Blip, searching for places, asking for an area.
7. One quiet line, "2 changes will be sent", while something waits. Signing out with waiting changes asks first.

## Acceptance
- [ ] Ten changes made offline arrive once and in order, also when the page is closed in the middle, and when the first answer is lost on the way
- [ ] A refused change goes away with a notice, and those that depend on it
- [ ] Two tabs send nothing twice
- [ ] The offline journey still passes, with its texts changed to the new behaviour

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |

## Out of scope
The browser's background sync: iPhones have none.

## Evidence
`docs/evidence/phase-3/3d.md`
