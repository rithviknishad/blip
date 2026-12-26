# 0012. Voice is ears and a mouth around the text director

Status: Proposed, unverified
Date: 2026-12-26

## Context

Phase 2 adds live conversation in English, Malayalam and a mix. ElevenLabs was preferred, with better or cheaper options welcome.

## Decision

Speech becomes text, our own text director decides, and the reply becomes speech. First picks: ElevenLabs Scribe v3 Live for listening (`scribe_v3_live`, from the browser with a 15-minute single-use token) and ElevenLabs v4 Turbo for speaking (`eleven_v4_turbo`, through the backend). The text model is a tie between Claude Haiku 5.5 and GPT-6 Luna, which S5 settles.

## Options considered

- **One hosted voice model** (Gemini Live, OpenAI Realtime). Fewer steps and maybe faster, but typed and spoken requests would be two brains with two sets of tests, and swapping means rewriting. Similar cost for the cheapest ones.
- **ElevenLabs Agents.** Handles the whole conversation, at two to four times the cost, with the tools defined in its dashboard.
- **Sarvam** for listening and speaking. Cheaper, and older versions did better on Malayalam. It needs a relay through our server. First to try if Scribe fails on Malayalam.
- **The browser's own speech recognition.** Free, but not dependable for Malayalam in Safari.

## Evidence

`docs/evidence/phase-0/provider-research.md`, prices read on 2026-12-26. Expected cost: about $3.20 to $6.60 a month. **Unverified:** S2 and S5 were not run, because there were no keys. Malayalam accuracy is the main risk: independent tests of an older Scribe version show 16 to 23% word errors.

The research was done by a Claude model and lists a Claude model as a pick. That is a conflict of interest, so S5 runs both.

## Consequences

One prompt, one schema and one set of tests for typing and voice. Each part can be swapped alone. Harder: three services add up to more delay than one, and we handle interruptions ourselves. ElevenLabs may train on content unless that is turned off in the account, which must happen before the first real recording.

## Reopen if

S2 gets fewer than 8 of 10 phrases right, or the time from end of speech to first sound is over 2 seconds.
