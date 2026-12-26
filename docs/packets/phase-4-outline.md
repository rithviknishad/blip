# Phase 4: outlines

**Alerts at a time** are a packet of their own, [4E](phase-4/4e-time-alerts.md), and need no native app (ADR 0028). The rest below needs Xcode, a paid Apple developer account and the user's phone.

Not ready to build. ADR 17 (Capacitor) is not verified, so the phase starts with a spike: can a web app in Capacitor on the user's iPhone watch places in the background and alert with the phone locked?

| Packet | Goal | Owns | Must settle first |
|---|---|---|---|
| 4A Shell | The app runs as a real iPhone app, with login, map, mic and GPS | `native/` | The spike. An Apple developer account, how the app is put on the phone, and whether it loads the site or carries it |
| 4B Which places | A pure function picks the places worth watching | `frontend/src/geofence/` | Apple's limit on watched regions (20 when this was written, check it), and the smallest radius that works |
| 4C Alerts | "300 m from the gallery", with quiet hours, at most one for each mission a day | `native/` notification code | What the app knows while the page is not running: the engine needs a copy of the day that it can read |
| 4D Join up | A normal day on the battery, and every refused permission | tests and docs | How to measure the battery over a day |

**Order:** the spike, then 4A and 4B in parallel, 4C, 4D.

**Exit test:** `BUILD.md`, Phase 4.
