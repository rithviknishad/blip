"""
Rules that no linter knows about. Run by `make check-repo`. Standard library only.

1. AI vendors are named only inside `providers/` folders (rule 15, ADR 0023).
2. No secrets or local settings are tracked by git (rule 7).
3. No test is skipped or run alone (rule 4).
4. The app does not import from `spikes/`.
"""

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CODE = {".py", ".ts", ".tsx", ".mts", ".mjs", ".js", ".html", ".json", ".css"}
VENDORS = re.compile(
    r"eleven[_ -]?labs|anthropic|\bclaude\b|openai|\bgpt-?\d|gemini|sarvam|deepgram",
    re.IGNORECASE,
)
# Dependencies have to be named where they are installed.
VENDOR_OK = {
    "frontend/package.json",
    "frontend/package-lock.json",
    "backend/pyproject.toml",
    # How to add Blip to an agent. That is a client, not a provider of Blip's own AI.
    "frontend/public/locale/en/agents.json",
    "mcp/scripts/claude-code.mjs",
}
SECRET_FILE = re.compile(r"(^|/)\.env(\.(?!example$)[^/]*)?$|\.local\.json$|\.pem$|\.key$")
SECRET_TEXT = re.compile(
    r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk[-_][A-Za-z0-9_-]{20,}|\bAKIA[0-9A-Z]{16}\b"
)
SKIPPED = re.compile(
    r"\b(?:it|test|describe)\.(?:only|skip|todo|fixme)\b|@(?:unittest\.)?skip\b|\bxit\("
)
SPIKES = re.compile(r"""(?:from|import)\s*\(?\s*["'][^"']*spikes/""")


def tracked_and_new():
    """Files git knows about or would add, so a new file is checked before its commit."""
    out = subprocess.run(
        ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        cwd=ROOT,
        check=True,
        capture_output=True,
        text=True,
    ).stdout
    return sorted({name for name in out.split("\0") if name and (ROOT / name).is_file()})


def problems(name):
    path = Path(name)
    if SECRET_FILE.search(name):
        yield 0, "this file must not be in git"
    in_app = name.startswith(("backend/", "frontend/", "mcp/"))
    if path.suffix not in CODE | {".md", ".yaml", ".yml", ".sh", ".toml"}:
        return
    text = (ROOT / name).read_text(encoding="utf-8", errors="replace")
    is_code = in_app and path.suffix in CODE
    for number, line in enumerate(text.splitlines(), 1):
        if SECRET_TEXT.search(line):
            yield number, "this looks like a secret"
        if not is_code:
            continue
        if (
            name not in VENDOR_OK
            and "providers" not in path.parts
            and (found := VENDORS.search(line))
        ):
            yield number, f'"{found.group()}" may only appear in a providers/ folder'
        if SKIPPED.search(line):
            yield number, "do not skip a test or run one alone"
        if SPIKES.search(line):
            yield number, "the app must not import from spikes/"


def main():
    names = tracked_and_new()
    found = [
        f"{name}:{number}: {msg}" for name in names for number, msg in problems(name)
    ]
    print("\n".join(found) or f"check-repo: {len(names)} files, no problems")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
