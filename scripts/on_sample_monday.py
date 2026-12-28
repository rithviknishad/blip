"""
`manage.py` with a clock that begins on the Monday of the sample world, and goes on from
there. Run it in backend/. Only for check-e2e-real.sh: the pages of its journeys are on that
day, and to the server of another month, what they did would be too long ago to matter.
"""

import sys
from datetime import datetime
from pathlib import Path

from django.core.management import execute_from_command_line
from django.utils import timezone

sys.path.insert(0, str(Path.cwd()))
real_now = timezone.now
began, monday = real_now(), datetime.fromisoformat("2026-12-28T00:30:00+00:00")
# Everything in the backend asks this function, also the dates that a row gets by itself.
timezone.now = lambda: monday + (real_now() - began)

if __name__ == "__main__":
    execute_from_command_line(["manage.py", *sys.argv[1:]])
