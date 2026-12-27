# 0028. Alerts by time, with web push

Status: Accepted
Date: 2026-12-26

## Context

Alerts belong in the pocket. Alerts near a place need a native app (ADR 0017): a paid Apple account, Xcode and the user's phone. Alerts at a time do not. iPhones show web push for web apps on the home screen since iOS 16.4.

## Decision

- **Web push for alerts at a time**, now. Alerts near a place stay with ADR 0017.
- **The app makes the plan, the server only keeps the time.** The engine on the device works out the alerts of the next 7 days and sends them as a list of times and missions. So the engine still exists once (ADR 0007).
- Whoever changes the day sends the plan again: the app, and the MCP server, which has the same engine.
- The server sends each alert once, at its minute, and drops it when its mission has changed since the plan was made.
- The text is encrypted for the device, as web push demands. Apple and Google see that something was sent, and when.

## Options considered

- **The server derives the day itself.** A second engine in Python.
- **A calendar feed.** Works everywhere, but no "Done", and other people's software reads the day.

## Evidence

`docs/evidence/phase-4/4e.md`: against a push service of its own, the message arrives, decrypts and says the right thing, once, also after a restart. Not tried: a real phone, and the services of Apple, Google, Mozilla and Microsoft.

## Consequences

Alerts work with the phone locked and the app closed. Harder: a plan can be up to 7 days old if the app is not opened. The alert says the time it is about, so an old one is still true or not sent.

## Reopen if

The native app of Phase 4 exists. It can do both.
