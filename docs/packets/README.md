# Packets

One packet is one job for one worker. A worker gets `docs/RULES.md` and its packet, and nothing else. `BUILD.md`, section 8, says how the orchestrator runs them.

`python3 scripts/check_packets.py` checks them, and is part of `make check`: every section is there, every file and text they name exists, and no two packets of a wave own the same path.

## Phase 1: the map I use every day

| Wave | Packets | Merge in this order |
|---|---|---|
| 1 | [1A Engine and world](phase-1/1a-engine.md), [1B Markers](phase-1/1b-markers.md), [1C Mission API](phase-1/1c-mission-api.md), [1D Place search API](phase-1/1d-place-search-api.md), [1J AI routes](phase-1/1j-ai-api.md), [1N Navigation](phase-1/1n-navigation.md), [1Q Director core](phase-1/1q-director-core.md) | 1A first, then any |
| 2 | [1E Place search](phase-1/1e-place-search.md), [1F Mission form](phase-1/1f-mission-form.md), [1G Mission card](phase-1/1g-mission-card.md), [1H Hosting](phase-1/1h-hosting.md), [1K Director bar](phase-1/1k-director-bar.md), [1L Desktop](phase-1/1l-desktop.md), [1M Settings](phase-1/1m-settings.md), [1P HUD](phase-1/1p-hud.md) | 1P and 1G first, 1L last |
| 3 | [1I Join up](phase-1/1i-join-up.md), [1R Evaluation](phase-1/1r-director-evaluation.md) | any |

At most 4 workers at once, so waves 1 and 2 take two rounds each.

**The ground is laid.** Every Phase 1 screen already has its route, its place in `AppLayout.tsx`, and a stub that a packet fills in. Shared state is in `frontend/src/atoms/`. Parts of the HUD talk only through those atoms, the address of the page, and `data-key` for desktop keys. That is why packets of one wave can be built apart.

## Phase 2: voice

| Wave | Packets |
|---|---|
| 1 | [2A Voice routes](phase-2/2a-session-api.md), [2B Audio](phase-2/2b-audio.md), [2C Replan](phase-2/2c-replan.md), [2D Overlay](phase-2/2d-overlay.md) |
| 2 | [2E Speech adapter](phase-2/2e-providers.md), [2F Voice evaluation](phase-2/2f-voice-evaluation.md) |
| 3 | [2G Join up](phase-2/2g-join-up.md) |

Before wave 1: finish S2 (listening), and read these packets again with what Phase 1 taught. 2A and 2C each name something the orchestrator adds first.

## Later

Phase 3 is in [phase-3](phase-3), with the world map and agents over MCP. [Phase 4 outlines](phase-4-outline.md).
