"""
Checks docs/packets/ against the checklist in BUILD.md, section 9. Standard library only.

1. Every section of the template is there, and at most 8 files to read first.
2. Every path in "Read first" exists, or belongs to a packet of an earlier wave.
3. Every text key such as `hud:unlocked` is in the English locale files.
4. No two packets of one wave own the same path.
5. No open choices: "as needed", "etc.", "TBD".
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PACKETS = ROOT / "docs" / "packets"
LOCALE = ROOT / "frontend" / "public" / "locale" / "en"
SECTIONS = (
    "Serves",
    "Read first",
    "You own",
    "Build",
    "Acceptance",
    "Checks",
    "Out of scope",
    "Evidence",
)
HEAD = re.compile(r"^Phase (\d), wave (\d), depends on: .+", re.M)
PATH = re.compile(
    r"`((?:frontend|backend|docs|scripts|deploy|evals|spikes|BUILD\.md)[^`\s]*)`"
)
KEY = re.compile(
    r"`(common|map|hud|mission|place|director|voice|settings|auth):([a-z0-9_.*]+)`"
)
VAGUE = re.compile(r"\bas needed\b|\betc\.|\bTBD\b|\bif necessary\b", re.I)


def sections(text):
    parts = re.split(r"^## (.+)$", text, flags=re.M)
    return dict(zip(parts[1::2], parts[2::2], strict=True))


def flat(value, prefix=""):
    for key, child in value.items():
        if isinstance(child, dict):
            yield from flat(child, f"{prefix}{key}.")
        else:
            yield prefix + key


def paths(text):
    return [found.split("#")[0].rstrip("/") for found in PATH.findall(text)]


def owned(text):
    """Paths it may write. What follows "except" is not its own."""
    lines = (re.split(r", except\b|\. Do not\b", line)[0] for line in text.splitlines())
    return {path for line in lines for path in paths(line)}


def inside(path, folders):
    return any(path == folder or path.startswith(f"{folder}/") for folder in folders)


def main():
    problems, packets = [], []
    texts = {
        file.stem: set(flat(json.loads(file.read_text()))) for file in LOCALE.glob("*.json")
    }
    for file in sorted(PACKETS.glob("phase-*/*.md")):
        text = file.read_text()
        name = file.stem
        head, parts = HEAD.search(text), sections(text)
        missing = [title for title in SECTIONS if title not in parts]
        if not head or missing:
            problems.append(f"{name}: no first line or section: {missing}")
            continue
        order = (int(head[1]), int(head[2]))
        packets.append((order, name, owned(parts["You own"]), parts))
        if (count := len(re.findall(r"^\d+\. ", parts["Read first"], re.M))) > 8:
            problems.append(f"{name}: {count} things to read first, at most 8")
        problems += [f'{name}: vague: "{word}"' for word in VAGUE.findall(text)]
        for space, key in KEY.findall(text):
            pattern = re.compile(re.escape(key).replace(r"\*", ".*") + r"(_one)?")
            if not any(pattern.fullmatch(known) for known in texts[space]):
                problems.append(f"{name}: no text {space}:{key}")

    for order, name, mine, parts in packets:
        done = [(theirs, p) for o, _, theirs, p in packets if o < order]
        earlier = {path for theirs, _ in done for path in theirs}
        evidence = {path for _, p in done for path in paths(p["Evidence"])}
        for path in paths(parts["Read first"]):
            made = inside(path, earlier) or any(e.startswith(f"{path}/") for e in evidence)
            if not (ROOT / path).exists() and not made:
                problems.append(f"{name}: no such file: {path}")
        for other_order, other, theirs, _ in packets:
            if other_order == order and other > name:
                both = {p for p in mine if inside(p, theirs)}
                both |= {p for p in theirs if inside(p, mine)}
                problems += [f"{name} and {other} both own {path}" for path in both]

    print("\n".join(problems) or f"check-packets: {len(packets)} packets, no problems")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
