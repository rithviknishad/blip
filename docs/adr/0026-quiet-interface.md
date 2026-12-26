# 0026. A quiet interface over a loud map

Status: Accepted
Date: 2026-12-26

## Context

The user finds the first interface bulky and asks for one that is clean, sharp and minimal, like CareUI. The map should still feel like the map of GTA 6.

## Decision

- **The map carries the colour. The interface does not.** Surfaces are neutral and nearly black, with hairlines and one soft shadow.
- **One typeface, sentence case.** Barlow Condensed stays on the map, on markers and in the mission-complete banner.
- **The main button is white.** The orange gradient belongs to the mic and to a finished mission.
- **Fewer boxes.** What Blip says stands in the panel of the objective. The mic is inside the bar. The filter and the map buttons are one strip each.
- **Nothing is said twice.** A plain line that repeats the objective is only read out by a screen reader.
- **Smaller to see, not to hit.** Text is 15 px, corners are 6, 10 and 14 px. Targets stay at least 44 px, and main actions 48 px. The bar is 56 px high.

## Options considered

- **Take over CareUI's components.** They are light, green and made for forms. The app already has its own parts on the same base library, so only the look had to change.
- **A light interface by day.** Two sets of contrasts to keep right, and panels would compete with the pale map.

## Evidence

`docs/evidence/phase-2/look/`. `docs/design/check-contrast.mjs`: 62 pairs, no failure. Every browser journey passes, with its accessibility check.

## Consequences

The design of Phase 0 changes, and the mockups follow because they share these styles. BUILD.md asked for a mic and bar of 64 px. They are still the largest controls on the map.

## Reopen if

A control is hard to hit on the move, on a real phone.
