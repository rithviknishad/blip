# 2B Audio
Phase 2, wave 1, depends on: Phase 1
Goal: clean sound from the microphone in, Blip's voice out, and silence the moment I start to talk.

## Serves
| Moment | What the AI does |
|---|---|
| I'm travelling | A full conversation without touching the screen, and I can interrupt |

## Read first
1. `frontend/src/voice/types.ts` (frozen: `SpeechPlayer`, `VoiceError`)
2. `frontend/src/lib/geolocation.ts` (how a device feature is wrapped, with its errors)
3. `docs/adr/0012-voice-cascade.md`
4. `frontend/vite.config.mts`: how the worker of the map gets its own file
5. `frontend/src/mocks/vitest.setup.ts`

## You own
- `frontend/src/voice/audio/`
- `frontend/tests/journeys/audio.spec.ts` and `frontend/tests/pages/audio.html`
- `frontend/vite.config.mts`, only the lines that serve the test page

## Build
1. `microphone.ts`: `openMicrophone(onChunk: (pcm: Int16Array) => void, onLevel?: (level: number) => void): Promise<{ sampleRate: 16000; close: () => void }>`.
   - `getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } })`. It must be the first `await` after the tap, or iOS refuses it. `NotAllowedError` is `permission_denied`, `NotFoundError` is `no_microphone`.
   - One shared `AudioContext`, made on the first tap and resumed when it is `suspended` or `interrupted` (iOS after a call).
   - `pcm-worklet.js`, an `AudioWorkletProcessor` that averages down from the device's rate to 16 kHz and sends 100 ms at a time (1,600 samples). Load it from its own file with `?worker&url` or `new URL(..., import.meta.url)`, never from a `blob:` address: the security policy forbids that for scripts.
   - `level`: the loudness of a chunk from 0 to 1, `min(1, rms * 6)`.
   - `close` stops every track, so that the phone's microphone light goes off.
2. `player.ts`: `createPlayer(): SpeechPlayer`, on one `HTMLAudioElement`. `unlock()` is called from a tap and plays 50 ms of silence, so that iOS allows sound later. `play` waits for the end. `stop` pauses, drops the source, and resolves `play`. A new `play` stops the last one. Free every `blob:` address.
3. `speechGate.ts`, pure: `createSpeechGate({ threshold: 0.12, chunks: 3 })` with `push(level): boolean`, true once the level was above the threshold for 3 chunks in a row. The overlay uses it to stop Blip when I talk. After `reset()` it starts again.
4. `keepAwake.ts`: `keepAwake(): Promise<() => void>` with the Screen Wake Lock, renewed when the page returns. Without support, it does nothing.
5. `index.ts` exports these.

## Acceptance
- [ ] `resample.test.ts`: from 48,000, 44,100 and 24,000 Hz, a sine of 440 Hz keeps its frequency within 1% and its length within one chunk. Put the arithmetic in `resample.js`, which the worklet and the test both import
- [ ] `player.test.ts` and `speechGate.test.ts`: every rule above
- [ ] `frontend/tests/journeys/audio.spec.ts`, only on Chromium with `--use-fake-device-for-media-stream`: a chunk arrives within 500 ms, has 1,600 samples, is not silent, and after `close` no track is live. The test page is `frontend/tests/pages/audio.html`, served only when `BLIP_FIXTURES` is set
- [ ] "NOT RUN: real microphone in Safari" is in the evidence. It is part of the exit test

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/voice/audio` | exit 0 |
| `make check` | exit 0 |

## Out of scope
Words, a vendor, the overlay, recording to a file, Bluetooth buttons.

## Evidence
`docs/evidence/phase-2/2b.md`
