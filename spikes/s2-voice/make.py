"""python make.py <out folder>: test recordings (16 kHz WAV) from invented phrases, then the delay of spoken replies. Reads the key from .env, prints no secret."""
import json, subprocess, sys, time, urllib.error, urllib.request, wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from phrases import PHRASES
OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
env = dict(l.split("=", 1) for l in (Path(__file__).resolve().parents[2] / ".env").read_text().splitlines() if "=" in l and not l.startswith("#")); K = env["ELEVENLABS_API_KEY"].strip().strip("'\"")
VOICES = {"en": ["yqCNEx5ghicmJyXUOqTz", "VzpSvJsTu0BvRUgOoMMU"], "ml": ["nwF9kno37KLFzO3lKSzs", "896Jb7AxcYyesi7deFZe"]}
def speak(voice, text, model, fmt="pcm_16000"):
    t = time.perf_counter(); r = urllib.request.Request(f"https://api.elevenlabs.io/v1/text-to-speech/{voice}/stream?output_format={fmt}", method="POST", headers={"xi-api-key": K, "Content-Type": "application/json"}, data=json.dumps({"text": text, "model_id": model}).encode())
    try:
        with urllib.request.urlopen(r, timeout=30) as f: head = f.read(1024); first = time.perf_counter() - t; return head + f.read(), first, time.perf_counter() - t
    except urllib.error.HTTPError as e: sys.exit(f"{e.code} {e.read().decode()[:300]}")
def save(path, pcm):
    with wave.open(str(path), "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000); w.writeframes(pcm)
def one(job):
    name, lang, text, i = job; p = OUT / f"{name}--v{i}.wav"
    if not p.exists(): save(p, speak(VOICES[lang][i], text, "eleven_v4")[0])
    n = OUT / f"{name}--v{i}-street.wav"  # the same with loud street-like noise
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(p), "-filter_complex", "anoisesrc=color=brown:sample_rate=16000:amplitude=0.35[n];[0:a][n]amix=inputs=2:duration=first:normalize=0", "-ar", "16000", "-ac", "1", str(n)], check=True); return len(text)
jobs = [(n, l, t, i) for n, l, t, _, _ in PHRASES for i in (0, 1)]; 
for j in {(x[1], x[3]): x for x in jobs}.values(): one(j)  # a library voice joins the account on first use, one at a time
with ThreadPoolExecutor(3) as ex: chars = sum(ex.map(one, jobs))
print(len(jobs), "recordings,", chars, "characters")
for text in ("Ferry at 6:40 AM, then the stall unlocks.", "Parcel after 4 PM. The gallery opens after that. Friday's ferry is at 7:15 AM."):
    for _ in range(3): a, first, total = speak(VOICES["en"][0], text, "eleven_v4_turbo", "mp3_44100_64"); print(f"reply {len(text)} characters: first sound {first:.2f} s, all {total:.2f} s, {len(a) // 1024} KB")
