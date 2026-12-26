# Provider research: voice and text

Date read for every source: **2026-12-26**. Prices are US dollars before tax unless marked. Nothing was tried live, because there are no API keys. Source numbers such as [E1] point to the list at the end.

## 1. Recommendation

| Decision | Pick | Runner-up |
|---|---|---|
| Voice design | **A. Cascade**: browser speech-to-text, our own text endpoint, text-to-speech | B with Gemini Live (`gemini-live-1`) |
| Speech-to-text | **ElevenLabs Scribe v3 Live** (`scribe_v3_live`) | Sarvam Saaras v4 (`saaras:v4`) |
| Text-to-speech | **ElevenLabs v4 Turbo** (`eleven_v4_turbo`), proxied by the backend | Sarvam Bulbul v4 Flash (`bulbul:v4-flash`) |
| Text model | **Claude Haiku 5.5** (`claude-haiku-5-5`), thinking off or low effort | GPT-6 Luna (`gpt-6-luna`) |

Expected cost: about **$3.20 to $6.60 a month** (section 6).

Conflict of interest: this research was done by a Claude model, and it recommends a Claude model for text. The two text picks have the same list price and neither has a published Malayalam score that I could read. Treat the text choice as a tie to be settled by spike S5, running both.

### Why the cascade

1. **One brain.** Typed and spoken requests use the same prompt, schema and tests. In design B the voice model decides the commands, so there are two behaviours to test.
2. **Strict output.** Haiku 5.5, GPT-6 Luna and the Gemini text models support schema-constrained output [A3][O2][G7]. `gemini-live-1` does not support structured outputs, only function calling [G5].
3. **iPhone audio.** WebKit bug 326286 (open) reports crackling playback on iOS 27.0 and 27.0.1 whenever the microphone is open with echo cancellation. One user found 27.2 clean, and WebKit has not confirmed a fix [W3]. A cascade can close the microphone before it speaks. A full-duplex conversation cannot.
4. **Private backend.** The build plan keeps the backend on a private network. An ElevenLabs agent with a custom LLM needs an endpoint ElevenLabs can reach, and its guide sets up a public URL [E9]. That combination would mean exposing the backend.
5. **Easy to swap.** Each of the three parts can be replaced alone.

What the cascade gives up: natural interruption, tone of voice, and some speed. If those matter more than consistency later, `gemini-live-1` is the one to try, at a similar cost.

## 2. What the older notes got wrong

| Older note | Now |
|---|---|
| `gemini-3.8-live` | Still exists and is stable, but Google calls it previous generation and recommends `gemini-live-1` [G2] |
| `gpt-realtime-2.1` | Still a current Realtime model [O1][O3]. OpenAI also has a newer full-duplex line, `gpt-live-1.2` [O4] |
| Gemini 3.8 Flash for text | Previous generation [G2]. Its price **doubles on 2027-01-01**, from $0.75 / $3.75 to $1.50 / $7.50 per million tokens [G1] |
| Gemini connection lasts about 10 minutes | About 60 minutes on `gemini-live-1` [G4]. Another Google page limits audio-only sessions to 15 minutes unless session management is used [G3] |
| Gemini token: 1 minute to start, 30 minutes of use | Confirmed as the defaults, single use [G4] |
| Input 16 kHz, output 24 kHz, 16-bit PCM | Confirmed [G6] |
| Gemini function calls do not block by default | Confirmed for `gemini-live-1`; can be set to `BLOCKING` only at minimal thinking [G8] |

## 3. Malayalam speech recognition: the main risk

Vendor pages and independent tests disagree by a wide margin.

| Source | What it says about Malayalam | Notes |
|---|---|---|
| ElevenLabs docs [E2] | "Excellent" tier, 5% word error rate or less | For **Scribe v2**. No tier is published for v3 or v3 Live |
| ElevenLabs Malayalam page [E3] | 4.6% for Scribe v1 in a table; 3.1% (FLEURS) and 5.5% (Common Voice) in the text, no version | Vendor-reported; the page contradicts itself |
| Voice of India paper [B1] | Sarvam Audio and Saarika 2.5 **18.9%**, Gemini 3 Pro 21.7%, Scribe v2 **23.0%**, Gemini 3 Flash 27.1%, GPT-4o Transcribe 97.0% | Spontaneous phone calls, often on cheap phones. Spelling variants are not counted as errors |
| Voice of India report, August 2026 draft [B2] | Saaras v3 **12.2%**, Gemini 3 Pro 16.3%, Scribe v2 **16.4%**, OpenAI Realtime Whisper 37.6% | Says its Malayalam figures cannot be checked against the released raw data |

What follows from this:

- Expect far more errors than "Excellent" suggests. Our audio should be cleaner than phone calls, so the truth is probably between the two sets. That is a guess until S2 runs.
- In both tests Sarvam beat ElevenLabs on Malayalam. The tests used **older versions of both** (Saaras v3 and Scribe v2). I found no independent Malayalam test of Scribe v3 Live or Saaras v4.
- OpenAI transcription did badly on Malayalam in both tests, so it is not a candidate.
- No source gives an error rate for Malayalam mixed with English.

**Spike S2 should run Scribe v3 Live and Saaras v4 on the same recorded phrases** and score the resulting commands, not only the words.

## 4. Voice candidates

### 4.1 ElevenLabs realtime speech-to-text

| Question | Finding |
|---|---|
| Current model | `scribe_v3_live`, launched 2026-11-10 [E4]. `scribe_v2_realtime` is still available, and is still the API default, so set the model explicitly [E5] |
| Malayalam | Listed among the supported languages; v2 accuracy tier only [E2] |
| Mixed languages | v3 Live has a multilingual mode (`multilang_mode`) that follows mid-sentence switches and writes each language in its own script [E2][E5]. No accuracy figures are published [E4] |
| Price | $0.22 per hour; key terms add $0.05 per hour [E1]. Silence is billed [E2] |
| Browser login | Single-use token of type `realtime_scribe` from `POST /v1/single-use-token/{type}`. Valid 15 minutes, consumed on first use. `max_session_duration_seconds` can cap the session [E6] |
| Audio | PCM at 8, 16, 22.05, 24, 44.1 or 48 kHz, or 8 kHz mu-law. Default is PCM 16 kHz [E5] |
| End of turn | Built in: `manual` (default), `vad`, or `turn_prediction` (v3 Live only). Silence fallback defaults to 1.5 s [E7] |
| Watch out | The JavaScript SDK enum does not include `turn_prediction` yet; use the WebSocket parameter [E7]. The languages it covers are not stated |

Key terms (up to 100 for realtime [E2]) matter here: the user's own place names can be sent with each session.

### 4.2 ElevenLabs text-to-speech

| Model | Malayalam | Latency claim (median, without network) | Price per 1,000 characters |
|---|---|---|---|
| `eleven_v4_turbo` | Yes | about 100 ms | $0.04 |
| `eleven_v4` | Yes | not stated | $0.08 |
| `eleven_v3` | Yes | not stated | $0.08 |
| `eleven_v3_conversational` | Yes | about 165 ms | $0.04 |
| `eleven_flash_v2_5` | **No** | about 100 ms | $0.04 |
| `eleven_multilingual_v2` | **No** | not stated | $0.08 |

Languages and latency from [E8], prices from [E1].

Browser token: a `tts_websocket` single-use token exists [E6], but the guide says that WebSocket does **not** support `eleven_v3` or `eleven_v4`, and does not mention v4 Turbo [E10]. The HTTP streaming endpoint documents only the API key [E11]. So plan to **stream speech through the Django backend**. Our replies are one or two finished sentences, so WebSocket text streaming would add little.

### 4.3 ElevenLabs Agents and Realtime API

| Question | Finding |
|---|---|
| Price | $0.08 per minute of call; LLM use is extra [E12]. LLM cost is passed through at the provider's rate, with some Gemini and Claude models 10% higher [E13] |
| Malayalam | Its v4 and v3 voices list Malayalam [E8]. The Agents language page could not be read (HTTP 403) |
| Client tools | Yes. They run in the browser and can return data if "Wait for response" is on [E14] |
| Custom LLM | Yes, OpenAI-compatible with streaming. Needs a reachable URL. Cannot be combined with ElevenLabs' own Realtime models [E9] |
| Browser login | Signed URL, valid 15 minutes to start [E15]. A WebRTC token endpoint exists, but its lifetime is not stated [E16] |
| Realtime API | `eleven_realtime_v1_mini` and `_max`, 90+ languages including Malayalam by reference to the v4 list [E8]. $0.08 per minute plus tokens: mini $0.20 in / $6.00 out, max $1.80 / $9.00 per million [E1] |

### 4.4 Gemini Live and OpenAI Realtime

| | `gemini-live-1` | `gpt-realtime-2.1` | `gpt-realtime-2.1-mini` | `gpt-live-1.2` |
|---|---|---|---|---|
| Audio in, per minute | $0.005 [G1] | $0.0192 (a) | $0.006 (a) | $0.05 per active minute, standby $0.02, backend model extra [O4] |
| Audio out, per minute | $0.018 [G1] | $0.0768 (a) | $0.024 (a) | included above |
| Malayalam | Listed (`ml`) [G3] | **No official list found** | same | not stated [O4] |
| Function calling | Yes [G5] | Yes [O5] | Yes [O3] | Yes [O4] |
| Browser login | Ephemeral token: 1 minute to start, 30 minutes of use, one session [G4] | Client secret: 10 minutes by default, 10 s to 2 h allowed [O6]. Session limit 60 minutes [O5] | same | Browser sends its offer to our server, which calls OpenAI with the key [O7] |

(a) Computed from 600 input and 1,200 output tokens per minute [O8] at $32 / $64 per million tokens, or $10 / $20 for mini [O1].

Hidden cost: both Gemini and OpenAI bill the **whole conversation so far** on every turn [G9][O8]. `gemini-live-1` also bills silence while it listens [G9].

### 4.5 Sarvam (added, because the independent tests favour it)

| Question | Finding |
|---|---|
| Speech-to-text | `saaras:v4`, streaming, `ml-IN` supported, voice activity detection built in, PCM at 8 or 16 kHz [V1] |
| Text-to-speech | Bulbul v4 Flash and v3 support Malayalam. Romanised input lowers quality, so replies must be in Malayalam script [V2] |
| Price | Speech-to-text INR 0.49 per minute. Bulbul v4 Flash INR 2.00 per 1,000 characters. GST is extra [V3] |
| Browser login | Only an API key is documented [V1]. The backend would have to **relay live audio** over its own WebSocket |

That relay is the main reason it is the runner-up and not the pick.

### 4.6 Google speech parts

`gemini-transcribe-live-1` supports `ml-IN`, mixed languages, built-in turn detection, 1,000 custom terms and ephemeral tokens [G10]. It costs about $0.0064 per minute, in plus out [G1], or about $0.38 per hour. `gemini-3.8-flash-lite-tts` lists Malayalam [G11] and costs $0.0015 per 10 seconds, rising to $0.003 on 2027-01-01 [G1]. This is a sound third option with a single key for everything.

### 4.7 Free fallback in the browser

| Part | Finding | Use it? |
|---|---|---|
| `SpeechRecognition` on iOS | Partial support since iOS 14.5 [W1]. WebKit bug 321436 (open, last changed 2026-12-03) reports it going silent on iOS 27.0 to 27.3 beta, in Safari tabs and in home-screen apps [W2]. In 2021 WebKit said it was not available in home-screen apps, and that bug was closed as "later" [W4]. Later reports show it did work in some home-screen apps on iOS 26 [W2] | **No** |
| Malayalam recognition | Malayalam is **not** in Apple's iOS dictation language list [W5] | No |
| `speechSynthesis` on iOS | Apple lists Malayalam for VoiceOver, Live Speech and Read & Speak [W5]. Whether Safari offers that voice to web pages is unverified | English yes; Malayalam only after a device test |

**The real fallback is the text box.** If speech-to-text fails, keep typing available. If text-to-speech fails, show the reply on screen.

## 5. Text model candidates

| Model | Input / output per million tokens | Strict output | Malayalam evidence | Speed (b) | Trains on paid API input? |
|---|---|---|---|---|---|
| **`claude-haiku-5-5`** | $0.10 / $0.50 [A1] | Yes, plus strict tools [A3] | None for Malayalam. Hindi 96.6% and Bengali 95.4% of its English score, at maximum effort [A4] | Low effort: 5.24 s, 221 tokens/s [B3] | No by default; deleted within 30 days [A5][A6] |
| **`gpt-6-luna`** | $0.10 / $0.50 [O1] | Yes, plus functions. In Chat Completions, functions need reasoning set to `none` [O2] | None found | No reasoning: 1.09 s; low: 2.03 s [B4] | No by default; abuse logs up to 30 days [O9] |
| `gemini-3.1-flash-lite` | $0.25 / $1.50 [G1] | Yes [G7] | Malayalam in Google's supported list [G12]; no score | not read | No on paid tier. **Yes on free tier** [G1][G13] |
| `gemini-3.5-flash-lite` | $0.30 / $2.50 [G1] | Yes [G7] | same | 4.71 s, 315 tokens/s [B5] | same |
| `gemini-helium` | $1.50 / $7.50 [G1] | Yes [G14] | same | not read | same |

(b) Time to first answer token, from Artificial Analysis. Its test prompts are not ours, so use these only for comparison.

Reasoning:

- **Cost does not decide this.** The cheapest and the flash-lite models are within about $2 a month of each other.
- **For Haiku 5.5:** at low effort it scores 17 on the Artificial Analysis index [B3] against 9 for Luna [B4]. It is also the only one with published scores for any Indian language that I could read.
- **For Luna:** it answered sooner in the same tests. Haiku can turn thinking off [A2], which should close the gap, but I found no measurement of that.
- **Token count:** Haiku 5.5's tokenizer counts about 30% more tokens than Haiku 4.5 for the same text [A2]. Section 6 shows the effect.
- **Prompt hint:** Anthropic advises native script over transliteration [A4]. Scribe's multilingual mode writes each language in its own script, which fits. Typed Malayalam in Latin letters is the weak spot, so S5 must include it.
- The Claude API has no free tier, and the smallest credit purchase is $5 [A1].

## 6. Monthly cost

### Assumptions

- 30 days. 40 text calls a day = 1,200 a month, covering typed requests, spoken requests and briefs.
- **Low:** 5 voice minutes a day, 2,000 tokens in and 200 out per call. **High:** 10 voice minutes, 4,000 in and 400 out.
- Voice time is 60% user and 40% reply. Low = 90 + 60 minutes a month. High = 180 + 120.
- 1,000 characters is about 1 minute of speech, as ElevenLabs' price tables imply [E1].
- Google text-to-speech at 2027 prices. INR 92.8311 = $1, the RBI rate for 2026-12-24 [B6].
- No caching, no thinking tokens, no taxes, no free allowances.

### Parts

| Part | Low | High |
|---|---|---|
| Scribe v3 Live | 1.5 h x $0.22 = $0.33 | 3 h x $0.22 = $0.66 |
| Scribe key terms | 1.5 h x $0.05 = $0.08 | 3 h x $0.05 = $0.15 |
| ElevenLabs v4 Turbo | 60 x $0.04 = $2.40 | 120 x $0.04 = $4.80 |
| Saaras v4 | 90 x INR 0.49 = INR 44.10 = $0.48 | 180 x INR 0.49 = INR 88.20 = $0.95 |
| Bulbul v4 Flash | 60 x INR 2 = INR 120 = $1.29 | 120 x INR 2 = INR 240 = $2.59 |
| Gemini Transcribe Live | 90 x $0.0064 = $0.58 | 180 x $0.0064 = $1.15 |
| Gemini Flash-Lite TTS | 60 x $0.018 = $1.08 | 120 x $0.018 = $2.16 |
| Haiku 5.5 or Luna | 2.4M x $0.10 + 0.24M x $0.50 = $0.36 | 4.8M x $0.10 + 0.48M x $0.50 = $0.72 |
| Haiku 5.5 with 30% more tokens | $0.47 | $0.94 |
| Gemini 3.1 Flash-Lite | $0.60 + $0.36 = $0.96 | $1.20 + $0.72 = $1.92 |
| Gemini 3.5 Flash-Lite | $0.72 + $0.60 = $1.32 | $1.44 + $1.20 = $2.64 |
| Gemini Helium | $3.60 + $1.80 = $5.40 | $7.20 + $3.60 = $10.80 |

### Design A: cascade

| Combination | Low | High |
|---|---|---|
| **Scribe v3 Live + Haiku 5.5 + v4 Turbo (pick)** | 0.33 + 0.08 + 0.36 + 2.40 = **$3.17** | 0.66 + 0.15 + 0.72 + 4.80 = **$6.33** |
| Same, with 30% more Haiku tokens | $3.27 | $6.55 |
| Same, with Luna | $3.17 | $6.33 |
| Saaras v4 + Haiku 5.5 + Bulbul v4 Flash (runner-up, GST extra) | 0.48 + 0.36 + 1.29 = $2.13 | 0.95 + 0.72 + 2.59 = $4.26 |
| Scribe v3 Live + Haiku 5.5 + Gemini Flash-Lite TTS (cheapest) | $1.85 | $3.69 |
| Google only: Transcribe Live + 3.5 Flash-Lite + Flash-Lite TTS | 0.58 + 1.32 + 1.08 = $2.98 | 1.15 + 2.64 + 2.16 = $5.95 |

### Design B: hosted voice

Assumes 20 of the 40 daily calls are spoken and go to the voice model with the same snapshot. The other 20 go to Haiku 5.5 ($0.18 low, $0.36 high). These are **lower bounds** for Gemini and OpenAI, because re-billed history is left out.

| Option | Low | High |
|---|---|---|
| `gemini-live-1` | audio 1.53 + text 1.44 + typed 0.18 = $3.15 | 3.06 + 2.88 + 0.36 = $6.30 |
| `gpt-realtime-2.1-mini` | 1.98 + 1.01 + 0.18 = $3.17 | 3.96 + 2.02 + 0.36 = $6.34 |
| `gpt-realtime-2.1`, no cache hits | 6.34 + 7.68 + 0.18 = $14.20 | 12.67 + 15.36 + 0.36 = $28.39 |
| `gpt-live-1.2` + Luna behind it | 7.50 + 0.18 + 0.18 = $7.86 | 15.00 + 0.36 + 0.36 = $15.72 |
| ElevenLabs Agents + Haiku-priced LLM | 12.00 + 0.18 + 0.18 = $12.36 | 24.00 + 0.36 + 0.36 = $24.72 |
| ElevenLabs Realtime v1 Mini | $13.14 | $26.28 |

### Paying ElevenLabs

Pay as you go is offered without a commitment [E1]. The Starter plan is $6 a month and lists 27 hours of realtime transcription **or** 75,000 characters of v4 speech [E1]. At list prices each of those is worth about $6, so the plan looks like one $6 pool. If so, the high case ($0.66 + $0.15 + $4.80 = $5.61) fits inside Starter. That is my inference; the page does not say the pool is shared.

## 7. Privacy

- **ElevenLabs may train on inputs and outputs by default.** Its privacy policy says so, with an opt-out under "Terms and Privacy", then "Data use" [E17]. The opt-out only covers later data, and the policy does not say how it applies to API traffic. **Turn this off before the first real recording.** Zero-retention mode is for enterprise customers only [E18].
- Google: use a paid project. The free tier may use content for improvement, with human review [G13].
- Anthropic and OpenAI do not train on API data by default [A5][O9].
- Sarvam: opt-in only for training [V4]. Workspace data is kept **indefinitely** until the owner sets a period; zero retention is available for its model APIs [V5].

## 8. Keeping providers easy to swap

- Three separate interfaces: speech-to-text, text-to-speech, command model. Provider and model names live in settings.
- The token endpoint returns the provider name, URL, token, expiry and audio format, so the browser adapter is chosen at run time.
- Our own command schema is the source of truth. Validate every reply on the server, because each vendor supports a different part of JSON Schema [A3][G15].
- Keep speech-to-text able to run in relay mode through the backend. Sarvam would need it.

## 9. Not verified

1. Scribe v3 Live accuracy on Malayalam, and on Malayalam mixed with English. Only v2 figures exist.
2. Whether Saaras v4 still beats Scribe v3 Live on Malayalam. The tests compared older versions.
3. How natural v4 Turbo and Bulbul v4 Flash sound in Malayalam. "Listed" is not "good".
4. That v4 Turbo works on the HTTP streaming endpoint. The models page recommends it for realtime use, but the endpoint page does not name it.
5. Text model accuracy on Malayalam, mixed or romanised requests. No published score was readable for either text pick.
6. Haiku 5.5 delay with thinking off, and the total delay of the cascade from end of speech to first sound.
7. Malayalam on any OpenAI voice model. OpenAI's text-to-speech guide does not list it [O10].
8. Whether Safari on iOS offers a Malayalam `speechSynthesis` voice to web pages.
9. Whether iOS 27.2 or later fixes the crackling and `SpeechRecognition` bugs. The reports are from users.
10. Whether ElevenLabs' training opt-out covers API traffic.
11. Whether the Starter plan is one shared pool. The page also gives two figures for free realtime hours (2.5 and 4.5).
12. The real token count of the snapshot, and the 60/40 split of voice time.
13. Lifetime of the ElevenLabs WebRTC token.

**How pages were read.** Most were read through a fetch tool that summarises pages, so quoted figures should be checked once more on the live page before an ADR relies on them. The four `platform.claude.com` pages came through as full text.

**Pages that could not be read:** ElevenLabs Agents language page and help-centre article on training (HTTP 403), the Haiku 5.5 system card (file too large; it may contain Malayalam results), Sarvam's developer and data-privacy pages (HTTP 404), and the per-language charts in OpenAI's IndQA post, which covers Malayalam but whose charts the fetch tool could not read.

## 10. Sources (all read 2026-12-26)

**ElevenLabs**
- [E1] https://elevenlabs.io/pricing/api
- [E2] https://elevenlabs.io/docs/overview/capabilities/speech-to-text
- [E3] https://elevenlabs.io/speech-to-text/malayalam
- [E4] https://elevenlabs.io/blog/scribe-v3
- [E5] https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime
- [E6] https://elevenlabs.io/docs/api-reference/tokens/create
- [E7] https://elevenlabs.io/docs/eleven-api/guides/how-to/speech-to-text/realtime/transcripts-and-commit-strategies
- [E8] https://elevenlabs.io/docs/overview/models
- [E9] https://elevenlabs.io/docs/eleven-agents/customization/llm/custom-llm
- [E10] https://elevenlabs.io/docs/eleven-api/guides/how-to/websockets/realtime-tts
- [E11] https://elevenlabs.io/docs/api-reference/text-to-speech/stream
- [E12] https://elevenlabs.io/pricing/agents
- [E13] https://elevenlabs.io/docs/eleven-agents/customization/llm
- [E14] https://elevenlabs.io/docs/eleven-agents/customization/tools/client-tools
- [E15] https://elevenlabs.io/docs/eleven-agents/customization/authentication
- [E16] https://elevenlabs.io/docs/api-reference/conversations/get-webrtc-token
- [E17] https://elevenlabs.io/privacy-policy
- [E18] https://elevenlabs.io/docs/eleven-api/resources/zero-retention-mode

**Google**
- [G1] https://aistudio.google.com/docs/pricing
- [G2] https://aistudio.google.com/docs/models
- [G3] https://aistudio.google.com/docs/live-api/capabilities
- [G4] https://aistudio.google.com/docs/live-api/ephemeral-tokens
- [G5] https://aistudio.google.com/docs/models/gemini-live-1
- [G6] https://aistudio.google.com/docs/live-api
- [G7] https://aistudio.google.com/docs/models/gemini-3.5-flash-lite and https://aistudio.google.com/docs/models/gemini-3.1-flash-lite
- [G8] https://aistudio.google.com/docs/live-api/tools
- [G9] https://aistudio.google.com/docs/live-api/best-practices
- [G10] https://aistudio.google.com/docs/live-api/live-transcribe
- [G11] https://aistudio.google.com/docs/speech-generation
- [G12] https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models
- [G13] https://aistudio.google.com/docs/terms
- [G14] https://aistudio.google.com/docs/models/gemini-helium
- [G15] https://aistudio.google.com/docs/structured-output

**OpenAI**
- [O1] https://developers.openai.com/api/docs/pricing
- [O2] https://developers.openai.com/api/docs/models/gpt-6-luna
- [O3] https://developers.openai.com/api/docs/models
- [O4] https://developers.openai.com/api/docs/models/gpt-live-1.2
- [O5] https://developers.openai.com/api/docs/guides/realtime-conversations
- [O6] https://developers.openai.com/api/reference/resources/realtime/subresources/client_secrets/methods/create
- [O7] https://developers.openai.com/api/docs/guides/realtime-webrtc
- [O8] https://developers.openai.com/api/docs/guides/realtime-costs
- [O9] https://developers.openai.com/api/docs/guides/your-data
- [O10] https://developers.openai.com/api/docs/guides/text-to-speech

**Anthropic**
- [A1] https://platform.claude.com/docs/en/about-claude/pricing
- [A2] https://platform.claude.com/docs/en/models/haiku-5-5/whats-new-haiku-5-5
- [A3] https://platform.claude.com/docs/en/build-with-claude/structured-outputs
- [A4] https://platform.claude.com/docs/en/build-with-claude/multilingual-support
- [A5] https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training
- [A6] https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data

**Sarvam**
- [V1] https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/realtime-streaming.md
- [V2] https://docs.sarvam.ai/api-reference-docs/text-to-speech/models/bulbul
- [V3] https://docs.sarvam.ai/api-reference-docs/getting-started/pricing
- [V4] https://www.sarvam.ai/eula
- [V5] https://docs.sarvam.ai/api/platform/data-retention.md

**Apple and WebKit**
- [W1] https://caniuse.com/speech-recognition
- [W2] https://bugs.webkit.org/show_bug.cgi?id=321436
- [W3] https://bugs.webkit.org/show_bug.cgi?id=326286
- [W4] https://bugs.webkit.org/show_bug.cgi?id=225298
- [W5] https://www.apple.com/ios/feature-availability/

**Independent tests and rates**
- [B1] https://arxiv.org/html/2604.19151v4
- [B2] https://elevenlabsreport.ai.joshtalks.com/
- [B3] https://artificialanalysis.ai/models/releases/claude-haiku-5-5
- [B4] https://artificialanalysis.ai/models/gpt-6-luna-non-reasoning
- [B5] https://artificialanalysis.ai/models/gemini-3-5-flash-lite
- [B6] https://www.msei.in/markets/Currency/Historical-Data/RBIReferenceRateArchives.aspx
