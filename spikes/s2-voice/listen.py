"""S2. ./listen.sh <recordings folder> [clean|street]: plays each recording into live speech-to-text at real speed with a browser-style token,
sends the words to the text director, checks the answer, and measures the wait after the last word. Prints no secret."""
import asyncio, base64, json, sys, time, urllib.error, urllib.parse, urllib.request, wave
from pathlib import Path
import websockets
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "s5-text"))
import run as director, world
from phrases import PHRASES
FOLDER, KIND = Path(sys.argv[1]), (sys.argv[2:] or ["clean"])[0]
K = director.env["ELEVENLABS_API_KEY"].strip().strip("'\"")
TERMS = list(dict.fromkeys(t for p in world.W["places"] for t in [p["name"], *p["aliases"]] if len(t) <= 20))[:50]
def token():
    r = urllib.request.Request("https://api.elevenlabs.io/v1/single-use-token/realtime_scribe", method="POST", headers={"xi-api-key": K}, data=b"")
    try: return json.loads(urllib.request.urlopen(r, timeout=15).read())["token"]
    except urllib.error.HTTPError as e: raise SystemExit(f"No listening token: {e.code} {json.loads(e.read())['detail'].get('message')}")
def loudest_end(pcm):
    """Seconds until the last loud moment: the end of speech."""
    step = 3200; peaks = [max(abs(int.from_bytes(pcm[i + j:i + j + 2], "little", signed=True)) for j in range(0, min(step, len(pcm) - i) - 1, 40)) for i in range(0, len(pcm) - 40, step)]
    top = max(peaks); return (max(i for i, p in enumerate(peaks) if p > top * 0.12) + 1) * 0.1
async def hear(path):
    q = {"model_id": "scribe_v3_live", "token": await asyncio.to_thread(token), "audio_format": "pcm_16000", "commit_strategy": "turn_prediction", "end_of_turn_silence_ms": 700, "vad_silence_threshold_secs": 1.2, "multilang_mode": "true", "language_code": "en", "secondary_languages": ["ml"], "keyterms": TERMS, "no_verbatim": "true"}
    with wave.open(str(path)) as w: pcm = w.readframes(w.getnframes())
    clean = path.with_name(path.name.replace("-street", ""))
    with wave.open(str(clean)) as w: end = loudest_end(w.readframes(w.getnframes()))
    parts, log, t0, last = [], [], None, None
    async with websockets.connect("wss://api.elevenlabs.io/v1/speech-to-text/realtime?" + urllib.parse.urlencode(q, doseq=True), open_timeout=15) as ws:
        async def send():
            quiet = b"\0" * 3200
            for i in range(0, len(pcm) + 3200 * 30, 3200):
                await ws.send(json.dumps({"message_type": "input_audio_chunk", "audio_base_64": base64.b64encode(pcm[i:i + 3200] or quiet).decode(), "commit": False, "sample_rate": 16000})); await asyncio.sleep(max(0, t0 + (i / 32000) + 0.1 - time.perf_counter()))
        first = json.loads(await ws.recv()); assert first["message_type"] == "session_started", first
        t0 = time.perf_counter(); task = asyncio.create_task(send())
        try:
            while True:
                m = json.loads(await asyncio.wait_for(ws.recv(), 6 if not parts else 2.0)); k = m["message_type"]
                if k == "committed_transcript" and m["text"].strip(): parts.append(m["text"].strip()); last = time.perf_counter() - t0
                elif k not in ("partial_transcript", "committed_transcript", "eager_end_of_turn", "turn_resumed"): log.append(str(m)[:200])
                if last and time.perf_counter() - t0 > end + 2.5: break
        except (asyncio.TimeoutError, websockets.ConnectionClosed) as e: log.append(type(e).__name__)
        task.cancel()
    return " ".join(parts), (last - end) if last else None, log
async def one(gate, name, now, check, path):
    async with gate:
        words, wait, log = await hear(path)
        if not words: return name, path, "", None, None, f"heard nothing {log}"
        n, bad, a, m = await asyncio.to_thread(director.request, (name, words, now, {}, check)); return name, path, words, wait, m and m["s"], bad
async def main():
    gate = asyncio.Semaphore(4); jobs = [one(gate, n, now, check, p) for n, _, _, now, check in PHRASES for p in sorted(FOLDER.glob(f"{n}--v?{'-street' if KIND == 'street' else ''}.wav"))]
    res = await asyncio.gather(*jobs); waits = sorted(r[3] for r in res if r[3] is not None); think = sorted(r[4] for r in res if r[4])
    for n, p, words, wait, s, bad in res: print("FAIL" if bad else "ok  ", f"{p.stem:24}", f"{wait:.1f}s" if wait is not None else "", "|", words, "|", bad or "")
    print(f"== {KIND}: {sum(not r[5] for r in res)} of {len(res)} right; after the last word: {waits[len(waits)//2]:.1f} s to text (slowest {waits[-1]:.1f}), then {think[len(think)//2]:.1f} s to an answer; text cost ${director.spent[0]:.4f}")
asyncio.run(main())
