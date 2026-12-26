# 2D Voice overlay
Phase 2, wave 1, depends on: Phase 1
Goal: talking to the game looks and feels like part of the map, in every state, before any real voice is behind it.

## Serves
| The player expects | In our app |
|---|---|
| Talking to the game | Voice appears over the map, and a new marker drops in as I speak |

## Read first
1. `docs/design/screens/voice-overlay.html` (open all 10 states in a browser) and the voice part of `docs/design/screens/screens.css`
2. `docs/adr/0018-english-on-screen.md`
3. `frontend/src/voice/types.ts`
4. `frontend/public/locale/en/voice.json`
5. `frontend/src/components/Director/CommandBar.tsx`
6. `docs/design/README.md`: "Motion" and "Layout"

## You own
`frontend/src/components/Voice/`

## Build
1. `state.ts`, a pure reducer. States: `closed`, `listening { words, level }`, `thinking { words }`, `answer { line }`, `question { line, answers }`, `speaking { line }`, `silent`, `error { code: VoiceErrorCode }`, `offline`. Events: `open`, `partial`, `final`, `level`, `stop`, `send_now`, `outcome`, `spoken`, `interrupted`, `failed`, `close`. An event that does not fit the state changes nothing.
2. `heard.ts`: `isLatin(words)`: every letter matches `/\p{Script=Latin}/u`. When it is false, the overlay shows `voice:heard_other` instead of the words, also while thinking.
3. `VoiceOverlay.tsx`: props `{ state, onSendNow, onStop, onAnswer, onRetry, onTypeInstead, onInterrupt, onClose }`. No sound, no network and no vendor in it.
   - Markup and classes as in the mockup. The map stays visible and can be moved. Only the panel takes taps.
   - The wave has 7 bars that follow `level`. With reduced motion it is a still bar whose width follows `level`.
   - Words: `aria-live="off"` while listening, and `polite` for a line of Blip.
   - `offline`, `error` and `silent` always offer `type_instead`. `permission_denied` shows `voice:mic_denied`.
   - `speaking`: a tap anywhere on the panel interrupts.
   - The two main buttons are 56 px high: this is used on the move. Everything else follows ADR 0026: one quiet panel, no gradient but the wave, sentence case.
4. `FakeVoice.tsx`, used by tests only: plays a list of events with times against the overlay.

## Acceptance
- [ ] `state.test.ts`: every pair of state and event that does something, and that all others do nothing
- [ ] `VoiceOverlay.test.tsx`: every state; Malayalam words are never in the document; focus goes into the panel when it opens and back to the mic when it closes; `Escape` closes
- [ ] Screenshots of all 10 states at 390 px and 1440 px next to the mockups, and `expectAccessible` on each

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/components/Voice` | exit 0 |
| `make check` | exit 0 |

## Out of scope
The microphone, playing sound, asking the director, wiring to the mic button (2G).

## Evidence
`docs/evidence/phase-2/2d.md`
