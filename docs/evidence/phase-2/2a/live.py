"""
Asks the real service, through Blip's own adapter. Costs money: about 5 cents for all.
Reads the key from the environment and never prints it.

    cd backend && uv run --with websockets python ../docs/evidence/phase-2/2a/live.py <part>

speak   the wait for the first and the last sound, for some models, formats and voices
listen  the wait from the last word to the text, for some values of `options`.
        VOICE_RECORDINGS is a folder made by spikes/s2-voice/make.py
limit   a silent session with the adapter's own token: when does the vendor close it?
"""

import asyncio
import base64
import json
import os
import sys
import time
import urllib.parse
import wave
from pathlib import Path
from statistics import median

import django
import requests

sys.path.insert(0, str(Path.cwd()))
os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings.test"
django.setup()

from blip.voice.providers import elevenlabs  # noqa: E402

KEY = os.environ["ELEVENLABS_API_KEY"]
TEXT = "Ferry at 6:40 AM, then the stall unlocks."
NAMES = ["Harbour ferry jetty", "ferry", "Spice market", "market", "stall", "night market"]
NAMES += ["post office", "Community garden", "garden", "Harbour gallery", "gallery", "Post", "parcel"]
SOCKET = "wss://api.elevenlabs.io/v1/speech-to-text/realtime?"
STEP = 3200  # bytes in 100 ms


def speak():
    new, shared = requests, elevenlabs.http
    headers = {"xi-api-key": KEY}
    library, default = "yqCNEx5ghicmJyXUOqTz", "JBFqnCBsd6RMkjVDRZzb"  # of S2, and of the vendor's own guide
    turbo, usual = elevenlabs.SPEAKING_MODEL, elevenlabs.SPEAKING_FORMAT
    cases = {
        "a new connection": (new, library, turbo, usual),
        "as built, one connection": (shared, library, turbo, usual),
        "mp3_22050_32": (shared, library, turbo, "mp3_22050_32"),
        "a default voice": (shared, default, turbo, usual),
        "eleven_flash_v2_5": (shared, library, "eleven_flash_v2_5", usual),
        "the last three together": (shared, default, "eleven_flash_v2_5", "mp3_22050_32"),
    }
    times = {name: [] for name in cases}
    characters = 0
    for _ in range(3):
        for name, (http, voice, model, form) in cases.items():
            start = time.perf_counter()
            answer = http.post(
                f"{elevenlabs.API}/text-to-speech/{voice}/stream",
                params={"output_format": form}, json={"text": TEXT, "model_id": model}, headers=headers, timeout=10, stream=True,
            )
            if answer.status_code != 200:
                print(name, answer.status_code)
                continue
            characters += len(TEXT)
            chunks = answer.iter_content(elevenlabs.CHUNK)
            first = len(next(chunks))
            heard = time.perf_counter() - start
            size = first + sum(len(chunk) for chunk in chunks)
            times[name].append((heard, time.perf_counter() - start, size))
    print(f"{'':24} first sound: median, each              all of it: median   size")
    for name, runs in times.items():
        if runs:
            heard, whole, sizes = zip(*runs, strict=True)
            each = " ".join(f"{t:.2f}" for t in heard)
            print(f"{name:24} {median(heard):.2f} s  ({each})   {median(whole):.2f} s   {median(sizes) // 1024:.0f} KB")
    print(f"{characters} characters, ${characters * 0.04 / 1000:.3f}")


def end_of_speech(pcm):
    """Seconds until the last loud moment, as in S2."""
    peaks = [max(abs(s) for s in memoryview(pcm[i:i + STEP]).cast("h")[::20]) for i in range(0, len(pcm) - 40, STEP)]
    loud = [i for i, peak in enumerate(peaks) if peak > max(peaks) * 0.12]
    return (loud[-1] + 1) * 0.1


def connect(changes=()):
    import websockets

    session = elevenlabs.ElevenLabsSpeechToTextProvider().create_session(NAMES)
    options = {**session.options, **dict(changes), "token": session.token}
    query = {k: str(v).lower() if isinstance(v, bool) else v for k, v in options.items()}
    return websockets.connect(SOCKET + urllib.parse.urlencode(query, doseq=True), open_timeout=15)


async def send(socket, pcm, seconds):
    start = time.perf_counter()
    for i in range(0, int(seconds * 32000), STEP):
        sound = pcm[i:i + STEP].ljust(STEP, b"\0")
        await socket.send(json.dumps({"message_type": "input_audio_chunk", "audio_base_64": base64.b64encode(sound).decode(), "commit": False, "sample_rate": 16000}))
        await asyncio.sleep(max(0, start + i / 32000 + 0.1 - time.perf_counter()))


async def hear(gate, path, changes):
    with wave.open(str(path)) as file:
        pcm = file.readframes(file.getnframes())
    end, eager, finals = end_of_speech(pcm), [], []
    async with gate, connect(changes) as socket:
        assert json.loads(await socket.recv())["message_type"] == "session_started"
        start = time.perf_counter()
        seconds = end + 2.6
        sending = asyncio.create_task(send(socket, pcm, seconds))
        try:
            async with asyncio.timeout(seconds + 0.3):
                async for message in socket:
                    data, at = json.loads(message), time.perf_counter() - start - end
                    if data["message_type"] == "eager_end_of_turn":
                        eager.append((at, data["text"].strip()))
                    elif data["message_type"] == "committed_transcript" and data["text"].strip():
                        finals.append((at, data["text"].strip()))
        except TimeoutError:
            pass
        sending.cancel()
    return path.stem, eager, finals, seconds


def plain(text):
    return "".join(c for c in text.casefold() if c.isalnum())


async def listen():
    files = [p for p in sorted(Path(os.environ["VOICE_RECORDINGS"]).glob("*.wav")) if "street" not in p.stem]
    settings = {
        "as built (700 ms)": {},
        "700 ms, eager 0.6": {"eager_end_of_turn_threshold": 0.6},
        "400 ms, eager 0.6": {"end_of_turn_silence_ms": 400, "eager_end_of_turn_threshold": 0.6},
        "400 ms, eager 0.4, end 0.8": {"end_of_turn_silence_ms": 400, "eager_end_of_turn_threshold": 0.4, "end_of_turn_threshold": 0.8},
    }
    used, gate = 0, asyncio.Semaphore(4)
    for name, changes in settings.items():
        results = await asyncio.gather(*(hear(gate, file, changes) for file in files))
        used += sum(r[3] for r in results)
        waits = sorted(finals[-1][0] for _, _, finals, _ in results if finals)
        cut = [stem for stem, _, finals, _ in results if len(finals) > 1]
        lost = [stem for stem, _, finals, _ in results if not finals]
        print(f"{name}: text {median(waits):.2f} s after the last word, slowest {waits[-1]:.2f}. Cut in two: {len(cut)} of {len(results)}. Lost: {len(lost)}")
        if "eager_end_of_turn_threshold" in changes:
            # The guess that would have been right: the last one, if its words are the final ones.
            right = [(e[-1][0], f[-1][0]) for _, e, f, _ in results if e and len(f) == 1 and plain(e[-1][1]) == plain(f[0][1])]
            calls = sum(len(e) for _, e, _, _ in results)
            gain = median(f - e for e, f in right) if right else 0
            print(f"    a guess with the same words in {len(right)} of {len(results)}, {gain:.2f} s earlier (median). {calls} guesses in all")
        for stem in cut:
            print("    cut:", stem, "|", " / ".join(t for _, t in next(f for s, _, f, _ in results if s == stem)))
    print(f"{used:.0f} s of sound, ${used * 0.27 / 3600:.3f}")


async def limit():
    async with connect() as socket:
        start = time.perf_counter()
        sending = asyncio.create_task(send(socket, b"", 240))
        try:
            async for message in socket:
                kind = json.loads(message)["message_type"]
                if kind not in ("partial_transcript", "committed_transcript"):
                    print(f"{time.perf_counter() - start:6.1f} s  {kind}")
        except Exception as error:  # noqa: BLE001
            print(f"{time.perf_counter() - start:6.1f} s  {type(error).__name__}")
        seconds = time.perf_counter() - start
        print(f"{seconds:6.1f} s  closed with code {socket.close_code}, ${seconds * 0.27 / 3600:.4f}")
        sending.cancel()


part = sys.argv[1]
speak() if part == "speak" else asyncio.run({"listen": listen, "limit": limit}[part]())
