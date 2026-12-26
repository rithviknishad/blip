# 2A Voice routes
Phase 2, wave 1, depends on: Phase 1
Goal: the browser gets a short-lived pass to listen, the server turns a sentence into sound, and both stop at the monthly limit.

## Serves
None, supporting work.

## Read first
1. `docs/contracts/README.md`: "Errors", and `voice/session/`, `voice/speak/`, `ai/status/` under "AI"
2. `docs/evidence/phase-0/S2.md`
3. `backend/blip/voice/spec.py`, `views.py`, `providers/base.py`, `providers/fake.py`
4. `backend/blip/ai/usage.py` and `backend/blip/ai/providers/claude.py` (copy how an adapter fails and counts)
5. `backend/blip/ai/tests/test_ai.py`
6. `spikes/s2-voice/listen.py` and `make.py`: the requests that worked. Do not import them

## You own
`backend/blip/voice/`, except `spec.py` and `providers/base.py`

## Build
1. `views.py`: remove `StubMixin`.
   - Session: `off` gives 503 `provider_unavailable`. Then `check_limit(user)`. `words` for the provider: names and aliases of the user's places, then words of open mission titles longer than 3 letters; each at most 20 characters, no repeats, at most 50. Return `VoiceSessionReadSpec`, where `provider` is the name in the setting.
   - Speak: the same checks. A `StreamingHttpResponse` with the provider's `audio` and `content_type`, and `Cache-Control: no-store`.
   - Both record usage: `stt` and `tts`. A listening session is recorded when it is given out, with its longest possible cost, because the server does not see how long it lasted.
2. `providers/elevenlabs.py`, registered as `elevenlabs` in both registries. Key: `ELEVENLABS_API_KEY`. Use `requests`, `timeout=10`.
   - Listening: `POST https://api.elevenlabs.io/v1/single-use-token/realtime_scribe` with the header `xi-api-key`. `expires_at` is now plus 15 minutes. `max_seconds` is 180. `options`: `{"model_id": "scribe_v3_live", "audio_format": "pcm_16000", "commit_strategy": "turn_prediction", "end_of_turn_silence_ms": 700, "vad_silence_threshold_secs": 1.2, "multilang_mode": true, "language_code": "en", "secondary_languages": ["ml"], "no_verbatim": true, "keyterms": words}`. The languages come from `settings.BLIP_SPEECH_LANGUAGES`, default `en,ml`.
   - Speaking: `POST https://api.elevenlabs.io/v1/text-to-speech/{voice}/stream?output_format=mp3_44100_64` with `{"text", "model_id": "eleven_v4_turbo"}` and `stream=True`. The voice is `settings.BLIP_VOICE`; empty raises `ImproperlyConfigured`. Read the first chunk before returning, so that a failure is still a 503.
   - Cost in dollars: 0.27 an hour of listening, 0.04 for 1,000 characters.
   - Any answer but 200: `ProviderUnavailableError`. Log the status only.
3. The orchestrator adds `BLIP_SPEECH_LANGUAGES` to the settings and `.env.example` before this packet starts.

## Acceptance
- [ ] Tests patch `requests`. One for each: the exact request for both routes; the words, their limits and that no word holds a coordinate; each failure; at the limit; `off`; a text of 401 characters; signed out
- [ ] The key is in no answer, no log and no error message (one test looks for it in all three)
- [ ] `voice/speak/` streams: the first chunk is sent before the provider has finished

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=backend/blip/voice` | exit 0 |
| `make contracts && git diff --exit-code docs/contracts` | exit 0 |
| `make check` | exit 0 |

## Out of scope
Relaying audio through the server, storing audio or words, choosing a voice, a second vendor.

## Evidence
`docs/evidence/phase-2/2a.md`
