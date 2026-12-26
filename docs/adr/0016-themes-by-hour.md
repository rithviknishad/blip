# 0016. Day, sunset and night maps that follow the time

Status: Accepted
Date: 2026-12-26

## Context

The city in the reference game changes with the hour. A dark map is hard to read in sunlight.

## Decision

Three map styles from one generator. Sunset colours from 5:30 and 17:15, day from 6:45, night from 19:00, in the user's timezone. A setting can fix one. **The HUD stays dark in all three.**

## Options considered

- **Follow the phone's light or dark setting.** Says nothing about the time where the user is.
- **Real sunrise and sunset.** Needs position and season maths for a small gain. Easy to add later.
- **A light HUD by day.** Doubles the colours to check, and sheets would flash between looks.

## Evidence

62 colour pairs pass the contrast check, the lowest at 3.54 for a shape that needs 3. Renders of all three are in `docs/evidence/phase-0/S1.md`. **Unverified:** reading it outdoors in sunlight (S3).

## Consequences

Strong mood at no cost to legibility. Harder: a new map layer needs colours for three themes.

## Reopen if

The HUD is hard to read outdoors.
