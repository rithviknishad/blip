# 0017. The native shell is Capacitor, in Phase 4 only

Status: Proposed, unverified
Date: 2026-12-26

## Context

Alerts near a place need location in the background. iPhone web apps cannot do that.

## Decision

Phases 1 to 3 ship as a web app. Phase 4 wraps the same build in Capacitor and adds native code only for background regions and alerts.

## Options considered

- **React Native.** A second interface to build, and the map would have to be rebuilt.
- **Swift.** Best result for alerts, but nothing is shared.
- **Web push only.** Works for times, not for being near a place.

## Evidence

None yet. Nothing was built or tested in Phase 0.

## Consequences

No app store work until it pays off. Harder: iOS limits an app to 20 watched regions, so Phase 4 must choose which ones matter. A paid Apple developer account will be needed.

## Reopen if

Phase 4 starts, or iPhone web apps get background location.
