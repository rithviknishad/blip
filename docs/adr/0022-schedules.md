# 0022. Repeat patterns, per-date times, and a roster type

Status: Accepted
Date: 2026-12-26

## Context

The same drop can happen at a different time each day, set by a weekly roster. Nothing may be built around one person's routine.

## Decision

A mission has a repeat pattern (`once`, `daily`, `weekly`, `monthly` or `roster`) and a list of per-date overrides. `roster` has no pattern: only the listed dates exist. Windows may cross midnight. A mission may wait for several others, without cycles. `set_days` changes a whole week in one command with one undo.

## Options considered

- **Weekdays plus one time.** Cannot say "Monday 6:40, Tuesday off, Wednesday 2 pm".
- **iCalendar rules (RRULE).** Covers more, but it is hard for an AI to write correctly and hard to show in a form.
- **One mission per day.** Simple, but it loses the link between days, and unlock chains break each week.

## Evidence

74 engine cases, including roster days off, added days, night windows seen from both sides, short months and chains of three. The roster week is set in one sentence in the prototype.

## Consequences

Rotas, night shifts and monthly bills all fit. Harder: overrides pile up, so past ones will need cleaning, and one mission still has one place and one turn a day.

## Reopen if

A mission needs a different place on different dates, or more than one turn a day.
