# 2F Voice evaluation
Phase 2, wave 2, depends on: 1R, 2A
Goal: one command says how many spoken requests end in the right command, in English, Malayalam and a mix, quiet and loud.

## Serves
None, supporting work. It decides the exit test: at least 90% of the phrases give the right command and values.

## Read first
1. `evals/director/README.md`, `run.py` and `cases/requests.json` (from 1R: use the same form of `expect`)
2. `spikes/s2-voice/phrases.py`, `make.py` and `listen.py` (the start of this)
3. `docs/evidence/phase-0/S2.md`
4. `backend/blip/voice/providers/elevenlabs.py`
5. `docs/adr/0018-english-on-screen.md`

## You own
- `evals/voice/`
- the target `eval-voice` in the root `Makefile`

## Build
1. `evals/voice/phrases.json`: at least 40 phrases: 14 English, 13 Malayalam, 13 mixed. Each has `id`, `language`, `spoken` (the words as they are said, with numbers in words), `now`, `events` and `expect`, in the form of 1R. Use every command at least once, and every kind of time: a clock time, "after four", "tomorrow", a weekday, a whole week.
2. `evals/voice/record.py`: makes each recording with two voices per language from the text-to-speech adapter, 16 kHz, one at a time for a voice's first use, into `evals/voice/.recordings/` (git-ignored). It makes a second copy with loud street noise. It skips what exists.
3. `evals/voice/run.py --recordings <folder> --set clean|street|own`: plays each recording at real speed through the session route's `options` and a token, up to 4 at a time, then sends the words through `blip.ai.service.ask`, and compares.
   - `own` reads a folder of the user's own recordings, named by phrase ID. It is outside of the repo, and the program refuses a folder inside of it.
   - It prints for each language and set: right, total, the share of wrong words, the wait from the last word to the text, and to the command, median and slowest, and the cost.
   - `--limit` in dollars, as in 1R. `--provider fake` for a run without a key.
   - Results go to `evals/voice/results/`, with the words only for our own invented phrases, never for `own`.
4. Exit code 1 when under 90% are right.

## Acceptance
- [ ] The run with the fake provider works without a key, and is part of `make check` for one phrase
- [ ] Every phrase passes a check of its shape. No real name, place or routine
- [ ] The README says what the user does before recording: turn off training on their data in the account

The runs with the real provider are done by the orchestrator. Write "NOT RUN, waits for the orchestrator" in the evidence.

## Checks
| Command | Expect |
|---|---|
| `make eval-voice provider=fake` | runs to the end, prints the table |
| `make check` | exit 0 |

## Out of scope
Training or tuning, judging how the voice sounds, keeping the user's recordings.

## Evidence
`docs/evidence/phase-2/2f.md`
