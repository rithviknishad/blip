"""
Runs a command and writes what it printed into an evidence file, unedited.

    python3 scripts/evidence.py docs/evidence/phase-1/1a.md "make check"

The output goes under "## Output". Running the same command again replaces its old block
with the new one, so nobody has to copy, or correct, a result by hand. The exit code is
the command's own. Standard library only.
"""

import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KEEP = 15  # lines
COLOUR = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
RESULT = re.compile(
    r"\bpassed\b|\bfailed\b|^FAIL|^ERROR|^Ran \d|^OK\b|no problems|✘|Out of date|exit"
)


def git(*args):
    done = subprocess.run(
        ["git", *args], cwd=ROOT, capture_output=True, text=True, check=True
    )
    return done.stdout.strip()


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    file, command = Path(sys.argv[1]), sys.argv[2]
    process = subprocess.Popen(  # noqa: S602 (the caller's own command)
        command,
        shell=True,
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        errors="replace",
    )
    lines = []
    for line in process.stdout:
        sys.stdout.write(line)
        lines.append(COLOUR.sub("", line.rstrip()).replace("```", "'''"))
    code = process.wait()

    # Results from the middle, such as those of parallel parts, and then the last lines.
    middle = [line for line in lines[:-KEEP] if RESULT.search(line)][-KEEP:]
    shown = [*middle, "[...]", *lines[-KEEP:]] if len(lines) > KEEP else lines
    changed = " and changes that are not committed" if git("status", "--short") else ""
    block = "\n".join(
        [
            f"<!-- run: {command} -->",
            f"### `{command}`",
            "",
            f"Exit code **{code}**, {datetime.now().astimezone():%Y-%m-%d %H:%M}, "
            f"on `{git('rev-parse', '--short', 'HEAD')}`{changed}.",
            "",
            "```text",
            *shown,
            "```",
            "<!-- end -->",
        ]
    )
    text = file.read_text() if file.exists() else f"# {file.stem} evidence\n"
    if "\n## Output" not in text:
        text = text.rstrip() + "\n\n## Output\n\nWritten by `scripts/evidence.py`.\n"
    old = re.compile(rf"<!-- run: {re.escape(command)} -->.*?<!-- end -->", re.S)
    if old.search(text):
        text = old.sub(lambda _: block, text)
    else:
        text = text.rstrip() + f"\n\n{block}\n"
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(text)
    return code


if __name__ == "__main__":
    sys.exit(main())
