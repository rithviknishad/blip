# Design evidence: prototype and mockups

Date: 2026-12-26

| Acceptance item | Command | Exit code | Result |
|---|---|---|---|
| Prototype plays end to end | `node play.mjs webkit phone`, `webkit small`, `chromium desktop` in `spikes/s1-map` | 0 | No page errors at any size |
| Every mockup state holds its layout | `node mocks.mjs webkit phone`, `webkit small`, `chromium desktop` | 0 | 81 states at 3 sizes, 0 with issues |
| Colours can be read | `node docs/design/check-contrast.mjs` | 0 | 62 pairs, 0 failures, lowest 3.54 |
| Engine cases agree | `python spikes/engine/build_cases.py`, `node docs/design/prototype/engine.check.mjs` | 0 | 74 cases, 0 disagreements, 0 mismatches |

The play-through opens the map, reads the brief, types two missions and sees them land, undoes both, sets a week in one sentence, answers a question, starts a mission, rides there, completes it, sees the banner and watches the next one unlock. It then checks day, night, the voice demo and sideways overflow.

The mockup check looks for sideways scrolling, targets under 44 px, controls off screen, cut-off buttons, controls without a name, and unfilled text.

## Not run

- A real phone, a real screen reader, and a real AI. The AI replies in the prototype are scripted.

## Surprises

- The brief's fallback order put an any-time side trip above a ferry leaving in 20 minutes. BUILD.md was corrected.
- Long titles need a smaller size on a card at 320 px. Words broke in the middle before.

## Pictures

![Phone](img/mockups-phone-1.jpg)

![Phone](img/mockups-phone-2.jpg)

![Desktop](img/mockups-desktop.jpg)

Every state: open `docs/design/screens/index.html`.

## After approval, 2026-12-26

Malayalam left the mockups and the prototype. The long Malayalam title became a long English one, and the voice panel gained `other-language`. Run again: `mocks.mjs` at 3 sizes, 82 states each, 0 with issues. `play.mjs webkit phone` and `chromium desktop`: every step ok, 0 errors.
