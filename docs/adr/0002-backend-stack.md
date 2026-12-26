# 0002. Django, DRF, Pydantic, Postgres and Redis, managed with uv

Status: Accepted
Date: 2026-12-26

## Context

The plan asks for Care's backend stack and its pinned major versions unless one fails to install.

## Decision

Python 3.13, Django 6.0, DRF 3.16, Pydantic 2.12, simplejwt 5.5, psycopg 3.3, Postgres 17 and Redis 8. **One change from Care:** dependencies are managed with `uv` and `pyproject.toml` instead of Pipenv. Redis holds caches and rate limits only, never the only copy of anything. No Celery.

## Options considered

- **Pipenv, as in Care.** Slower to resolve, and each worktree would need its own long install. `uv` gives the same pinned lockfile.
- **FastAPI.** Fits Pydantic well, but loses the viewset, authorization and test patterns we are copying.
- **SQLite.** Enough for one user, but not the database Care's patterns and constraints were written for.

## Evidence

`docs/care-map.md`, "Versions" and sections 1 to 7. The checks in `docs/evidence/phase-0/backend.md` and `skeleton.md`.

## Consequences

Care patterns copy over with few changes. Harder: Care's Pipenv commands and Dockerfile lines do not apply as they are.

## Reopen if

A pinned version stops getting security fixes, or `uv` cannot install a package we need.
