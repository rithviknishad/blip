"""
Plays a recording to ElevenLabs as the app does (frontend/src/voice/providers/elevenlabs.ts),
and makes the recordings. The requests go through the app's own adapter, which holds the key.
"""

import asyncio
import base64
import json
from contextlib import suppress
from decimal import Decimal
from time import perf_counter
from urllib.parse import urlencode

import websockets

import providers
from blip.voice.providers import elevenlabs as app

ADDRESS = "wss://api.elevenlabs.io/v1/speech-to-text/realtime"
STEP = providers.SECOND // 10  # 100 ms, as the app sends it
# Seconds. The app closes the microphone this long after the thumb has let go, which is taken
# to be at the last word. `LONGEST` is how long it waits for the text after that.
TAIL, LONGEST = 0.2, 4.0

# The app speaks with a quicker model, which has no Malayalam. This one has (documentation
# of 2026-12-26), at the same price. It is a choice of the recordings, not of the app.
SAYING_MODEL = "eleven_v4_turbo"
# Two voices of the vendor's library for each language, as in S2. Mixed sentences are said
# by the Malayalam ones.
MALAYALAM = ("nwF9kno37KLFzO3lKSzs", "896Jb7AxcYyesi7deFZe")
VOICES = {"en": ("yqCNEx5ghicmJyXUOqTz", "VzpSvJsTu0BvRUgOoMMU"), "ml": MALAYALAM, "mix": MALAYALAM}


class Voice(providers.Voice):
    def hear(self, session, sound):
        heard, started = providers.Heard(), perf_counter()
        try:
            asyncio.run(listen(session, sound, heard))
        except (OSError, TimeoutError, websockets.WebSocketException) as error:
            heard.problem = type(error).__name__
        heard.seconds = perf_counter() - started
        heard.cost = app.PRICE_PER_HOUR * Decimal(str(heard.seconds)) / 3600
        return heard

    def say(self, text, language, take):
        response = app.post(
            f"text-to-speech/{VOICES[language][take]}/stream",
            params={"output_format": "pcm_16000"},
            json={"text": text, "model_id": SAYING_MODEL},
        )
        return response.content, app.PRICE_PER_CHARACTER * len(text)


async def listen(session, sound, heard):
    options = {k: str(v).lower() if isinstance(v, bool) else v for k, v in session["options"].items()}
    query = urlencode({**options, "token": session["token"]}, doseq=True)
    async with websockets.connect(f"{ADDRESS}?{query}", open_timeout=15) as socket:
        started = json.loads(await asyncio.wait_for(socket.recv(), 15))
        if started["message_type"] != "session_started":
            heard.problem = started["message_type"]
            return
        start = perf_counter()
        playing = asyncio.create_task(play(socket, sound, start))
        until = sound.end + TAIL + LONGEST
        try:
            while (left := start + until - perf_counter()) > 0:
                message = json.loads(await asyncio.wait_for(socket.recv(), left))
                if message["message_type"] == "committed_transcript":
                    if text := message["text"].strip():
                        heard.sentences.append((text, perf_counter() - start - sound.end))
                    if playing.done():
                        return
                elif "error" in message:
                    heard.problem = message["message_type"]
                    return
        except TimeoutError:
            heard.problem = "no text"
        finally:
            playing.cancel()
            with suppress(asyncio.CancelledError, websockets.WebSocketException):
                await playing


async def play(socket, sound, start):
    """At real speed, up to the moment when the thumb lets go. Then it asks for the text."""
    pcm = sound.pcm[: int((sound.end + TAIL) * providers.SECOND) // 2 * 2]
    for i in range(0, len(pcm), STEP):
        await send(socket, pcm[i : i + STEP])
        await asyncio.sleep(max(0, start + (i + STEP) / providers.SECOND - perf_counter()))
    await send(socket, b"", commit=True)


async def send(socket, pcm, commit=False):
    audio = base64.b64encode(pcm).decode()
    await socket.send(json.dumps({"message_type": "input_audio_chunk", "audio_base_64": audio, "commit": commit, "sample_rate": providers.RATE}))
