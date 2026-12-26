"""
Makes the recordings of phrases.json: two voices for each phrase, and each one again on a
loud street. It skips what is there.

Run from backend/, so that the app's own environment is used (`make eval-voice` does it):
  uv run --locked python ../evals/voice/record.py --provider fake
  uv run --locked --with websockets==17.4 python ../evals/voice/record.py --provider live

Files: .recordings/<phrase id>--v0.wav and <phrase id>--v0-street.wav. The fake ones go to
.build/fake/. Exit codes: 0 all recordings are there, 1 the service failed or the limit was
reached, 2 phrases.json is wrong. The key is read by the app's own adapter, never here.
"""

import argparse
import os
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parents[1] / "backend")]

import phrases  # noqa: E402
import sound  # noqa: E402
from providers import PROVIDERS, get_voice  # noqa: E402

TAKES = (0, 1)
FOLDERS = {"live": HERE / ".recordings", "fake": HERE / ".build/fake"}


def parse_args():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    p.add_argument("--provider", required=True, choices=PROVIDERS)
    p.add_argument("--only", default="", help="comma-separated phrase IDs")
    p.add_argument("--limit", type=float, default=0.30, help="stop before the next recording once the estimated cost passes this many dollars")
    return p.parse_args()


def main():
    args = parse_args()
    wanted = phrases.chosen(args.only)
    os.environ["DJANGO_SETTINGS_MODULE"] = "config.settings.test"
    import django

    django.setup()
    from blip.utils.exceptions import ProviderUnavailableError

    folder, voice = FOLDERS[args.provider], get_voice(args.provider)
    folder.mkdir(parents=True, exist_ok=True)
    lock, spent, made, limit = threading.Lock(), Decimal(0), 0, Decimal(str(args.limit))

    def make(job):
        """True when both recordings are there."""
        nonlocal spent, made
        phrase, take = job
        clean = folder / f"{phrase['id']}--v{take}.wav"
        street = folder / f"{clean.stem}-street.wav"
        if not clean.exists():
            with lock:
                if spent > limit:
                    return False
            try:
                pcm, cost = voice.say(phrase["spoken"], phrase["language"], take)
            except ProviderUnavailableError:
                print(f"FAIL {clean.stem}: the voice service gave no sound", file=sys.stderr)
                return False
            sound.write(clean, pcm)
            street.unlink(missing_ok=True)
            with lock:
                spent, made = spent + cost, made + 1
        if not street.exists():
            sound.write(street, sound.on_the_street(sound.read(clean), clean.stem))
        return True

    jobs = [(phrase, take) for phrase in wanted for take in TAKES]
    # A voice of the vendor's library joins the account when it is first used. Two requests
    # at once for a new one are refused, so the first of each voice goes alone.
    first = {(phrase["language"], take): (phrase, take) for phrase, take in reversed(jobs)}
    done = [make(job) for job in first.values()]
    with ThreadPoolExecutor(3) as pool:
        done += pool.map(make, [job for job in jobs if job not in first.values()])
    print(f"recordings: {sum(done)} of {len(jobs)} are there, {made} new, ${spent:.4f}. Each one also on a loud street")
    return 0 if all(done) else 1


if __name__ == "__main__":
    raise SystemExit(main())
