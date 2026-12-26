# 2E Speech adapter
Phase 2, wave 2, depends on: 2A, 2B
Goal: the listening service sits behind our own interface, and a dropped connection does not lose a sentence.

## Serves
None, supporting work.

## Read first
1. `frontend/src/voice/types.ts` (frozen)
2. `frontend/src/voice/audio/index.ts` (from 2B)
3. `frontend/src/types/voice/voice.ts` and `voiceApi.ts`
4. `backend/blip/voice/providers/elevenlabs.py`: the `options` it sends
5. `spikes/s2-voice/listen.py`: the messages that worked. Do not import it
6. `frontend/src/voice/providers/vendors.json`
7. `docs/evidence/phase-0/S2.md`

## You own
`frontend/src/voice/providers/`, except `vendors.json`

## Build
1. `index.ts`: `loadSpeechToText(provider: string): Promise<SpeechToText>`. One dynamic `import()` for each name, `fake` and `elevenlabs`, so that a vendor's code loads only when it is used. An unknown name throws `VoiceError("provider")`.
2. `fake.ts`: `FakeSpeechToText` says the sentences in `sessionStorage` under `blip.mock.voice` (a JSON list), word by word, 80 ms apart, then `onFinal`. It opens no microphone.
3. `elevenlabs.ts`: `ElevenLabsSpeechToText`, on a plain `WebSocket`. The vendor's own package has no `turn_prediction`, so do not use it.
   - Address: `wss://api.elevenlabs.io/v1/speech-to-text/realtime` with `token` and every entry of `session.options` as parameters. A list repeats its name.
   - Open the microphone first (it needs the tap), keep the sound in memory until the server says `session_started`, then send everything in order.
   - Send: `{ "message_type": "input_audio_chunk", "audio_base_64": "...", "commit": false, "sample_rate": 16000 }`.
   - Receive: `partial_transcript` is `onPartial` with everything finished so far and the new text; `committed_transcript` with text is `onFinal`. Everything else that has an `error` ends the session: `auth_error` and `session_time_limit_exceeded` are `session_expired`, the others `provider`. Unknown messages are ignored.
   - `stop()`: send one last chunk with `commit: true`, wait at most 1.5 s for the text, close. `cancel()`: close at once, and call nothing afterwards.
   - A connection lost while listening: once, get a new session through the function given to the constructor, connect again, and send the sound since the last finished sentence (keep at most 30 s). A second loss is `network`.
   - After `session.max_seconds`, `stop()` by itself.
4. Never log a word, a token or an address with a token in it.

## Acceptance
- [ ] Tests with a fake `WebSocket` and a fake microphone: the address and its parameters; sound before `session_started` is sent in order; partial and final texts; `stop` with and without a last text; `cancel`; each error; one loss and its repeat; two losses; the time limit
- [ ] The build has the vendor's code in a file of its own, which the first page does not load
- [ ] `make check-repo` passes: the vendor's name is only in this folder

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/voice/providers` | exit 0 |
| `make check` | exit 0 |

## Out of scope
A real connection (the orchestrator runs one), a second vendor, choosing the end of a sentence ourselves.

## Evidence
`docs/evidence/phase-2/2e.md`
