# 0001. One repository, each half laid out like its Care repo

Status: Accepted
Date: 2026-12-26

## Context

Care keeps its backend and frontend in two repositories. Blip has one user, one deployment and several agents working at once against shared contracts.

## Decision

One repository. `backend/` follows `ohcnetwork/care`, `frontend/` follows `ohcnetwork/care_fe`. Contracts, designs, decisions and evidence live in `docs/`.

## Options considered

- **Two repositories, as in Care.** A contract change would need two pull requests that land together, and agents would work against different versions.
- **One repository with a shared package tool (Nx, Turborepo).** Adds a tool to learn, and the two halves share only JSON files.

## Evidence

`docs/care-map.md` lists each Care pattern and where it lives here.

## Consequences

One `make check` and one CI run cover both halves. Someone who knows Care finds every file where they expect it. Harder: the two halves cannot be released on separate schedules without extra work.

## Reopen if

The halves need separate releases, or a second app uses the backend.
