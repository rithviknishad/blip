# Skeleton evidence: everything together

Commit: `e43d110`
Date: 2026-12-26

| Acceptance item | Command | Exit code | Result |
|---|---|---|---|
| Everything passes on a fresh clone | `git clone`, then `make check` | 0 | 51 s, including installing the frontend |
| Two worktrees at the same time | The clone and a `git worktree`, each running `make check` | 0 and 0 | Own ports and databases, 48 to 51 s |
| Place works end to end | `scripts/check-e2e-real.sh`, part of `make check` | 0 | Safari's engine, real API and Postgres, page and API on different origins: create, edit, reopen, delete, undo |
| It cleans up after itself | List of databases and servers after the run | 0 | None left |
| One area alone | `make check-fast path=backend/blip/world` | 0 | 4 s |
| | `make check-fast path=frontend/src/commands` | 0 | 2 s |
| The fast check notices a problem | The same with a planted type error | 2 | Reported |
| The repo check notices problems | `scripts/check_repo.py` on five planted ones | 1 | All five reported |

## Output

`make check` in the fresh clone, shortened to the result lines:

```
check-repo: 466 files, no problems
ok   contracts:check 0.7s
ok   build 2.4s
ok   no mock server in dist
ok   build:mock 2.5s
ok   test 2.8s
ok   typecheck 3.3s
ok   lint 6.3s
Ran 108 tests in 9.995s
OK
ok   e2e 16.5s
  24 passed (16.1s)
All checks passed in 19.0s
  1 passed (8.9s)
make check  102.17s user 30.92s system 260% cpu 51.028 total
```

## What changed after the two halves were joined

- The event list and undo were built, because Place could not be shown end to end without them. Packet 1C adds undo for missions.
- An AI request can point to things it just made (`ref`), so "post the parcel, then see the gallery" works in one go.
- A coordinate in a command from the AI is refused.
- `event/?for_status=true` leaves out old history. Without it the app would load every event ever recorded at each start.
- The service worker no longer keeps answers of the API. The saved queries are the only offline copy.
- The app now saves at once when it is closed.

## Not run

- CI on GitHub. The workflow is written, but there is no remote.
- `make check` on Linux.
- Everything on a real iPhone (`S3.md`) and with a real AI (`S2.md`, `S5.md`).
- An update of the service worker from one version to the next.
- The Malayalam interface texts were written by a model. No native speaker has read them.

## Surprises

- The first try failed in both copies: 5 of 48 browser tests. Most of them depended on a map file that was only in the original checkout. A 1 MB extract of public map data is now part of the tests.
- Removing the second offline copy showed that data was lost when the app closed within 200 ms of loading. 2 of 16 runs failed. After the fix, 48 of 48 passed.

## Pictures

The real app, running on its mock server: ![Places](img/app-places.jpg)
