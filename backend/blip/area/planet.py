"""
The planet file of Protomaps, and the program `pmtiles` that cuts pieces out of it.

What that program prints is not logged, and not part of an error. It can hold a box or the
name of a file, and both say which cell was asked for. Only the last words of an error are
kept, such as "connection refused", and only when they can't be either of the two.
"""

import logging
import re
import subprocess
import time

import requests
from django.conf import settings

from blip.area.spec import AreaError

logger = logging.getLogger(__name__)

# The layers that the styles of the map know come from this version.
MAJOR_VERSION = "4"
BUILD = re.compile(r"([0-9]{8})\.pmtiles")
SIZE = re.compile(r"archive size of ([0-9.]+) ([kMGT]?)B")
LAST_WORDS = re.compile(r": ([A-Za-z0-9 /]{1,60})\s*$")  # no dot, comma or dash
UNITS = {"": 1, "k": 10**3, "M": 10**6, "G": 10**9, "T": 10**12}
# Seconds between the three tries.
PAUSES = (5, 20)


class CutError(Exception):
    """There will be no such piece. `reason` is an `AreaError`."""

    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason


class SourceError(Exception):
    """The source did not answer, or broke off. A moment later it may work."""


class BuildGoneError(Exception):
    """The list has a build whose file is not there any more."""


def cut(file, options, check_size):
    """
    Cuts a piece out of the newest build that is there, into `file`, and returns the day of
    that build, such as "20261224". `check_size` gets a number of bytes, first as planned
    and then as it is, and raises a CutError when that is too much.
    """
    deadline = time.monotonic() + settings.BLIP_AREA_MAX_MINUTES * 60
    for pause in (*PAUSES, 0):
        try:
            for day in newest_builds():
                try:
                    cut_from(day, file, options, check_size, deadline)
                except BuildGoneError:
                    continue
                return day
            logger.warning("The source of the map has none of the builds in its list.")
        except SourceError as error:
            logger.warning("The source of the map: %s", error)
        time.sleep(pause)
    raise CutError(AreaError.source_unavailable)


def newest_builds():
    """The days of all builds of the version we can draw, the newest first."""
    try:
        response = requests.get(
            settings.BLIP_PLANET_BUILDS_URL,
            headers={"User-Agent": "blip-map/1.0"},
            timeout=30,
        )
        response.raise_for_status()
        days = [
            match[1]
            for build in response.json()
            if build["version"].split(".")[0] == MAJOR_VERSION
            and (match := BUILD.fullmatch(build["key"]))
        ]
    except (
        requests.RequestException,  # also for an answer that is not JSON
        LookupError,
        TypeError,
        AttributeError,
    ) as error:
        msg = f"no list of builds ({type(error).__name__})"
        raise SourceError(msg) from None
    return sorted(days, reverse=True)


def cut_from(day, file, options, check_size, deadline):
    source = f"{settings.BLIP_PLANET_URL.rstrip('/')}/{day}.pmtiles"
    planned = SIZE.search(
        pmtiles("extract", source, file, *options, "--dry-run", deadline=deadline)
    )
    if planned is None:
        raise SourceError("the size of a piece is not known")
    check_size(float(planned[1]) * UNITS[planned[2]])
    pmtiles("extract", source, file, *options, deadline=deadline)
    pmtiles("verify", file, deadline=deadline)
    check_size(file.stat().st_size)


def pmtiles(*args, deadline):
    """Runs the program and returns what it printed."""
    try:
        done = subprocess.run(  # noqa: S603 (a list of arguments, and no shell)
            ["pmtiles", *args],  # noqa: S607 (the image has it in its path)
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            encoding="utf-8",
            errors="replace",
            timeout=deadline - time.monotonic(),
            check=False,
        )
    except subprocess.TimeoutExpired:
        # Not tried again: others wait for their area too.
        logger.warning("A cut took too long and was stopped.")
        raise CutError(AreaError.source_unavailable) from None
    if done.returncode == 0:
        return done.stdout
    if "HTTP error: 404" in done.stdout:
        raise BuildGoneError
    if "no space left on device" in done.stdout:
        raise CutError(AreaError.no_space)
    reason = LAST_WORDS.search(done.stdout)
    msg = f"{args[0]} failed ({reason[1] if reason else 'no reason given'})"
    raise SourceError(msg)
