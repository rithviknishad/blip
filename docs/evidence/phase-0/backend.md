# Backend skeleton evidence

> Written before the pieces were joined. `skeleton.md` has the later results: the event list and undo were built, and three rules in the mission spec changed.
Commit: not committed yet. Built on `749683f`, branch `p0/foundation`.
Date: 2026-12-26

All commands ran from the repo root on macOS (arm64, 14 cores) with Docker 29.7.2 and uv 0.12.5.

| Acceptance item | Command or screenshot | Exit code | Result |
|---|---|---|---|
| Lint, migrations, contracts and tests pass | `make -C backend check` | 0 | 91 tests, 4.8 s with services running |
| One area can run alone | `make -C backend test path=blip.world` | 0 | 43 tests |
| Works from a clean copy, beside another worktree | `make -C <copy>/backend check` and `make -C backend check` at the same time | 0 and 0 | Own project, ports and database each. The copy took 9 s |
| A foreign `DATABASE_URL` is ignored | The same run, with a wrong `DATABASE_URL` exported | 0 | Both used their own Postgres |
| Bare compose refuses to run | `docker compose ps` | not recorded | `required variable COMPOSE_PROJECT_NAME is missing a value` |
| Services start and are found | `scripts/dev-env.sh` | 0 | 34 s the first time with image downloads, 0.7 s when running |
| The API works over HTTP | `make -C backend run PORT=8791` and a script of 16 calls | 0 | Login, refresh, create, repeat, patch, delete, logout as in the contract |
| Production image | `docker compose --profile backend build backend` | 0 | 323 MB, runs as user `blip`, reports healthy |
| It refuses to start without its settings | `docker run <image> gunicorn config.wsgi` | not recorded | `ImproperlyConfigured: Set the DJANGO_SECRET_KEY environment variable` |
| Compose `backend` profile | `docker compose --profile backend up --detach --wait backend` | not recorded | Healthy, `/health/` answers |
| Duplicate commands at the same moment run once | `ConcurrentCommandTest`, 6 threads with real transactions | 0 | One place, one event, the same response for all |
| Postgres logs no position | A failing `INSERT INTO world_place` with latitude 12.345678, then a search of the log | - | The error is logged, the position is not (0 lines) |
| Example commands fit the frontend's schema | `ai_command.json` against `commands.schema.json` | 0 | Both valid |

**The tests notice when something breaks.** In a scratch copy, one thing was broken at a time. Each of these made at least one test fail: no `set_rollback()`; `exclude_unset`; `exclude_defaults`; a wrong stored response; no `token_version` check; places of every owner listed; missions keep a deleted place; the unique violation not handled.

## Output

`make -C backend check`, without the lines about creating and removing test databases:

```
uv run --locked ruff check .
uv run --locked python manage.py makemigrations --check --dry-run
uv run --locked python manage.py export_openapi --check
uv run --locked python manage.py test  --parallel --shuffle --noinput
All checks passed!
uv run --locked ruff format --check .
100 files already formatted
Creating test database for alias 'default'...
No changes detected
1 checked, 0 changed.
uv run --locked python manage.py export_examples --check
Using shuffle seed: 8621508976 (generated)
Found 91 test(s).
System check identified no issues (0 silenced).
22 checked, 0 changed.
...........................................................................................
----------------------------------------------------------------------
Ran 91 tests in 2.087s

OK
Used shuffle seed: 8621508976 (generated)
```

The production container, called by the same script. The search had `?near=...`, and the log does not show it:

```
POST /api/v1/place/ 200 9ms
POST /api/v1/place/ 200 6ms
PATCH /api/v1/place/7294b531-f748-4db7-acc5-67ed0324a5d2/ 200 8ms
DELETE /api/v1/place/7294b531-f748-4db7-acc5-67ed0324a5d2/ 204 9ms
GET /api/v1/place/ 200 5ms
ERROR 2026-12-26 06:13:01,585 django.request Not Implemented: /api/v1/place/search_external/
GET /api/v1/place/search_external/ 501 4ms
```

## Not run

- **Type checking.** mypy needs django-stubs and djangorestframework-stubs, so there is no `types` target.
- **A machine with an empty uv cache.** The clean copy reused this machine's downloads, so its 9 s is not a cold time.
- **A real `git clone`.** Nothing is committed, so the copy was made from the files git would track.
- **Linux on the host.** Only the image ran on Linux.
- **CORS from a real browser.** The preflight is tested with Django's client only.
- **`manage.py create_owner` with a typed password.** The prompt is tested with a mock.
- **Some checks after the last model change.** A mission title went from 120 to 200 characters at the end. `make check` and the image build ran again. The HTTP script, the clean copy and the deliberate breaks did not.

## Surprises

- **`exclude_unset=True` also drops unsent parts of nested values.** `{"recurrence": {"type": "daily"}}` would be stored without `every`. Updates dump `include=model_fields_set` instead: only sent fields change, and each is stored whole.
- **drf-spectacular describes requests as if they were responses.** `blip/utils/openapi.py` replaces its Pydantic support. Where a nested part differs, the request version is called `<Name>Request`.
- **gunicorn, Django's dev server and Postgres can all log a position:** the first two in the query string of the place search, Postgres in a failed statement. All three are turned off here. A proxy in front, and the production Postgres, need the same.
- **A probe by IP address fails Django's host check.** `/health/` therefore answers before that check.
- **psycopg uses the `binary` extra.** Care's `c` extra needs a compiler and libpq, which a fresh clone does not have.
- **`python manage.py check --deploy` gives 4 warnings** (W002, W003, W004, W008), about frames, CSRF, HSTS and the HTTPS redirect. The API sets no cookies and serves no pages, and HTTPS ends at the proxy.
- **Django is pinned to 6.0 because Care is.** PyPI has newer releases. Whether 6.0 misses security fixes was not checked.
