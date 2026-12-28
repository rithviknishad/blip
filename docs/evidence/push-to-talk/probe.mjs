/**
 * How the listening service behaves when the app says where a sentence ends (ADR 0030).
 * It sends invented sentences, made by a computer's voice, at real speed.
 *
 *     node probe.mjs <sounds.json> < <tokens>
 *
 * `sounds.json` has raw sound (16 kHz, 16 bits, base64) for `yes`, `gallery`, `parcel`
 * and `ml`. Standard input has "TOKENS" and single-use tokens, separated by commas. The
 * server that holds the key makes both. It costs about one cent, and prints no token.
 */
import { readFileSync } from "node:fs";
let input = "";
for await (const c of process.stdin) input += c;
const tokens = input
  .match(/TOKENS(.*)/)[1]
  .trim()
  .split(",");
const audio = JSON.parse(readFileSync(process.argv[2]));
const RATE = 16000,
  STEP = 3200;
const noise = (s, amp) => {
  const b = Buffer.alloc(s * RATE * 2);
  let y = 0;
  for (let i = 0; i < b.length; i += 2) {
    y = 0.9 * y + 0.1 * (Math.random() * 2 - 1);
    b.writeInt16LE(Math.round(y * amp), i);
  }
  return b;
};
const quiet = (s) => Buffer.alloc(Math.round(s * RATE) * 2);
const pcm = (k) => Buffer.from(audio[k], "base64");
async function run(name, sound, extra = {}) {
  const url = new URL("wss://api.elevenlabs.io/v1/speech-to-text/realtime");
  const o = {
    token: tokens.shift(),
    model_id: "scribe_v3_live",
    audio_format: "pcm_16000",
    commit_strategy: "manual",
    multilang_mode: "true",
    language_code: "en",
    secondary_languages: "ml",
    no_verbatim: "true",
    keyterms: "Harbour gallery",
    ...extra,
  };
  for (const [k, v] of Object.entries(o)) url.searchParams.append(k, v);
  const ws = new WebSocket(url);
  const log = [];
  let sentCommit = 0,
    partial = "",
    firstPartial = 0;
  const t0 = performance.now();
  const done = new Promise((r) => {
    ws.onclose = (e) => r(`closed ${e.code}`);
    setTimeout(() => r("TIMEOUT 8s after"), sound.length / 32 + 9000);
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.message_type === "partial_transcript") {
        if (m.text.trim() && !firstPartial)
          firstPartial = performance.now() - t0;
        partial = m.text;
        return;
      }
      if (m.message_type === "session_started") return go();
      log.push(
        `${m.message_type}${m.text !== undefined ? ` "${m.text}"` : ""}${m.error ? ` ${JSON.stringify(m.error).slice(0, 90)}` : ""}${sentCommit ? ` +${Math.round(performance.now() - sentCommit)}ms` : ""}`,
      );
      if (sentCommit) r("ok");
    };
  });
  const send = (b, commit = false) =>
    ws.send(
      JSON.stringify({
        message_type: "input_audio_chunk",
        audio_base_64: b.toString("base64"),
        commit,
        sample_rate: RATE,
      }),
    );
  async function go() {
    const s = performance.now();
    for (let i = 0; i * STEP < sound.length; i++) {
      send(sound.subarray(i * STEP, (i + 1) * STEP));
      await new Promise((r) =>
        setTimeout(r, Math.max(0, s + (i + 1) * 100 - performance.now())),
      );
    }
    send(Buffer.alloc(0), true);
    sentCommit = performance.now();
  }
  const end = await done;
  ws.close();
  console.log(
    `${name.padEnd(34)} ${(sound.length / 32000).toFixed(1)}s  ${log.join(" | ") || "-"}  [last partial "${partial}", first at ${Math.round(firstPartial)}ms] ${end}`,
  );
}
const tail = 0.25;
await run("yes, no tail", pcm("yes"));
await run("yes, 250 ms tail", Buffer.concat([pcm("yes"), quiet(tail)]));
await run("the gallery, tail", Buffer.concat([pcm("gallery"), quiet(tail)]));
await run("parcel, tail", Buffer.concat([pcm("parcel"), quiet(tail)]));
await run(
  "parcel, 3 s pause in the middle",
  (() => {
    const p = pcm("parcel");
    const m = Math.floor(p.length / 4) * 2;
    return Buffer.concat([
      p.subarray(0, m),
      quiet(3),
      p.subarray(m),
      quiet(tail),
    ]);
  })(),
);
await run("malayalam, tail", Buffer.concat([pcm("ml"), quiet(tail)]));
await run("only a hiss, 2 s", noise(2, 3000));
await run("only silence, 0.5 s", quiet(0.5));
await run("nothing at all", Buffer.alloc(0));
await run(
  "old turn option in manual mode",
  Buffer.concat([pcm("yes"), quiet(tail)]),
  { end_of_turn_silence_ms: "400" },
);
await run(
  "old vad option in manual mode",
  Buffer.concat([pcm("yes"), quiet(tail)]),
  { vad_silence_threshold_secs: "1.2" },
);
