# 0003. One installable React web app, iPhone first, with its own desktop layout

Status: Accepted
Date: 2026-12-26

## Context

The app is used on an iPhone every day and on a desktop often. Care's frontend stack is known and proven.

## Decision

React 19, TypeScript 6, Vite 8, TanStack Router and Query, Tailwind v4, shadcn-style parts on Base UI, zod 4, Jotai and i18next. One web app that installs to the home screen. Layouts split at 1024 px: sheets on phones, docked HUD panels and keyboard shortcuts on desktop. Safari on iPhone is the first browser tested, in WebKit.

## Options considered

- **A native iPhone app.** Best background location and voice, but no desktop, an app store account, and none of Care's frontend carries over. ADR 0017 adds a thin native shell later.
- **Two frontends.** Better tailored, but every feature is built and tested twice.
- **A phone layout stretched to desktop.** Cheapest, and it wastes the space that was asked for.

## Evidence

The prototype was played end to end in WebKit at 390 and 320 px wide and in Chromium at 1440 px with no errors. All 81 mockup states pass the layout checks at the same three sizes (`docs/evidence/phase-0/design.md`). **Unverified:** home-screen install, mic and GPS on a real iPhone (S3).

## Consequences

One code path for commands, engine and data. Harder: each screen needs two layouts and tests at three sizes. iPhone web apps cannot track location in the background.

## Reopen if

S3 shows that the mic or GPS does not work from a home-screen app.
