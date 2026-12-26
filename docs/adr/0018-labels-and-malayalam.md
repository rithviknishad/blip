# 0018. English map labels, with Malayalam in the interface

Status: Accepted
Date: 2026-12-26

## Context

The plan doubted that MapLibre could draw Malayalam correctly.

## Decision

Map labels use `name:en`, then `name`. Mission titles, place names and AI replies may be in Malayalam everywhere, including on the map. All interface text goes through i18next. English ships first.

## Options considered

- **Malayalam labels where the data has them.** The tiles have no `name:ml` field and almost no Malayalam in `name`, so a map would be 99% English anyway.
- **Both languages on each label.** Twice the text on a small screen.

## Evidence

`docs/evidence/phase-0/S1.md`. **The doubt was wrong:** drawn from local fonts, Malayalam on the map matches the browser's own text in both engines. Long Malayalam titles were checked in every mockup that shows a title.

## Consequences

Names people type in Malayalam look right on the map. Harder: Malayalam uses the phone's system font, so it looks slightly different on each device.

## Reopen if

The tiles gain Malayalam names.
