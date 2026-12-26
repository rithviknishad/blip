"""Recordings as 16 kHz, 16 bits, one channel. Standard library, and ffmpeg for other formats."""

import math
import random
import subprocess
import wave
from array import array

from providers import RATE, SECOND

STEP = RATE // 10  # 100 ms
BELOW_DB = 3  # the street, below the voice
TAIL = 4  # seconds that the street goes on after the last word


def read(path):
    if path.suffix.lower() == ".wav":
        with wave.open(str(path)) as file:
            if (file.getframerate(), file.getsampwidth(), file.getnchannels()) == (RATE, 2, 1):
                return file.readframes(file.getnframes())
    command = ["ffmpeg", "-loglevel", "error", "-i", str(path), "-ar", str(RATE), "-ac", "1", "-f", "s16le", "-"]
    return subprocess.run(command, check=True, capture_output=True).stdout


def write(path, pcm):
    part = path.with_suffix(".part")  # so that a run that is stopped leaves no half file
    with wave.open(str(part), "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(RATE)
        file.writeframes(pcm)
    part.rename(path)


def loudness(samples):
    """Of each 100 ms."""
    parts = (samples[i : i + STEP] for i in range(0, len(samples), STEP))
    return [math.sqrt(sum(s * s for s in part) / len(part)) for part in parts]


def end_of_speech(pcm):
    """Seconds until the last loud moment. Rough when there is noise."""
    levels = loudness(array("h", pcm))
    if not levels:
        return 0.0
    last = max(i for i, level in enumerate(levels) if level >= max(levels) * 0.08)
    return min((last + 1) / 10, len(pcm) / SECOND)


def on_the_street(pcm, seed, below_db=BELOW_DB):
    """
    The same with a loud street behind it: a low roar and some hiss, which swells as cars
    pass. It goes on after the last word, as a street does. The same seed gives the same
    street.
    """
    voice = array("h", pcm)
    chance = random.Random(seed)
    levels = [level for level in loudness(voice) if level > 0]
    # Only the moments with a voice in them count, not the pauses.
    spoken = [level for level in levels if level >= max(levels) * 0.08]
    wanted = math.sqrt(sum(level * level for level in spoken) / len(spoken)) / 10 ** (below_db / 20)
    length = len(voice) + TAIL * RATE
    roar, street, phase = 0.0, [], chance.uniform(0, math.tau)
    for i in range(length):
        hiss = chance.gauss(0, 1)
        roar += 0.15 * (hiss - roar)  # what is above about 400 Hz gets weaker
        street.append((roar + 0.05 * hiss) * (1 + 0.5 * math.sin(phase + math.tau * i / (4 * RATE))))
    scale = wanted / math.sqrt(sum(s * s for s in street) / length)
    voice.extend([0] * (TAIL * RATE))
    mixed = (int(v + s * scale) for v, s in zip(voice, street, strict=True))
    return array("h", (max(-32768, min(32767, s)) for s in mixed)).tobytes()
