"""
Makes the files of the map: the world, and one file for each area. `manage.py cut_areas`
runs it beside the API, one of it at a time.

No line of the log holds a cell, a name, a box or the name of a file.
"""

import logging
import re
import shutil
import time
from pathlib import Path
from uuid import uuid4

from django.conf import settings
from django.db import transaction

from blip.area import planet
from blip.area.cells import box
from blip.area.models import Area
from blip.area.spec import AreaError, AreaState

logger = logging.getLogger(__name__)

WORLD_OPTIONS = ["--maxzoom=5"]
AREA_OPTIONS = ["--minzoom=6", "--maxzoom=15"]
# After three failed tries. The world is the first thing a new installation needs.
WORLD_PAUSE = 5 * 60
# The only files that this program removes. A map that somebody put there stays.
AREA_FILE = re.compile(r"10-[0-9]{1,4}-[0-9]{1,4}-[0-9]{8}\.pmtiles")
NEW_FILE = re.compile(r"\.new-[0-9a-f]{32}\.pmtiles")
LEFTOVER_SECONDS = 60 * 60


def new_file(folder):
    """A name for a piece that is not finished. It is in the folder where it will stay."""
    return folder / f".new-{uuid4().hex}.pmtiles"


class Cutter:
    def __init__(self):
        self.folder = Path(settings.BLIP_MAP_FOLDER)
        self.areas = self.folder / "areas"
        self.world_again_at = 0
        # Files that had a row while this program ran. When the row goes, so do they.
        self.known = set()

    def start(self):
        self.areas.mkdir(exist_ok=True)
        # Fails here, with a clear message, when the folder can't be written.
        trial = new_file(self.areas)
        trial.touch()
        trial.unlink()
        Area.objects.filter(state=AreaState.cutting).update(state=AreaState.waiting)
        self.cut_lost_again()

    def cut_lost_again(self):
        """A backup has the rows and not the files, so after a restore they are cut again."""
        areas = Area.objects.filter(state=AreaState.ready).exclude(file=None)
        rows = areas.values_list("id", "file")
        lost = [id for id, file in rows if not (self.folder / file).is_file()]
        if lost:
            Area.objects.filter(id__in=lost).update(
                state=AreaState.waiting, file=None, bytes=0
            )
            logger.info(
                "Areas have lost their file: %d. They are cut again.", len(lost)
            )

    def step(self):
        """One round. True when there was an area to cut."""
        self.remove_leftovers()
        self.make_world()
        return self.cut_next()

    def remove_leftovers(self):
        """
        Files without a row: of areas that were removed, and pieces of a cut that broke
        off. One that this program has not seen with a row is left alone for an hour.
        """
        rows = Area.objects.exclude(file=None).values_list("file", flat=True)
        kept = {name.rsplit("/", 1)[-1] for name in rows}
        for path in [*self.folder.iterdir(), *self.areas.iterdir()]:
            is_area = path.parent == self.areas and AREA_FILE.fullmatch(path.name)
            if path.name in kept or not (is_area or NEW_FILE.fullmatch(path.name)):
                continue
            age = time.time() - path.stat().st_mtime
            if path.name in self.known or age > LEFTOVER_SECONDS:
                path.unlink()
                logger.info("Removed a file that belongs to no area.")
        self.known = kept

    def make_world(self):
        world = self.folder / "world.pmtiles"
        if world.exists() or time.monotonic() < self.world_again_at:
            return
        free = shutil.disk_usage(self.folder).free

        def check_size(size):
            if size > free:
                raise planet.CutError(AreaError.no_space)

        file = new_file(self.folder)
        try:
            planet.cut(file, WORLD_OPTIONS, check_size)
            file.replace(world)
            logger.info("The world map is ready.")
        except planet.CutError as error:
            self.world_again_at = time.monotonic() + WORLD_PAUSE
            logger.warning("There is no world map yet: %s", error.reason)
        finally:
            file.unlink(missing_ok=True)

    def cut_next(self):
        area = take_oldest()
        if area is None:
            return False
        room = min(
            settings.BLIP_AREA_TOTAL_MB * 1_000_000 - Area.used_bytes(),
            shutil.disk_usage(self.areas).free,
        )

        def check_size(size):
            if size > settings.BLIP_AREA_MAX_MB * 1_000_000:
                raise planet.CutError(AreaError.too_big)
            if size > room:
                raise planet.CutError(AreaError.no_space)

        began = time.monotonic()
        file = new_file(self.areas)
        edges = ",".join(f"{degrees:.5f}" for degrees in box(area.cell))
        try:
            day = planet.cut(file, [*AREA_OPTIONS, f"--bbox={edges}"], check_size)
            megabytes = file.stat().st_size / 1_000_000
            self.finish(area, file, day)
            seconds = time.monotonic() - began
            logger.info("An area is cut: %.1f MB in %.0f s", megabytes, seconds)
        except planet.CutError as error:
            self.save(area, state=AreaState.failed, error=error.reason)
            logger.warning("An area is not cut: %s", error.reason)
        finally:
            file.unlink(missing_ok=True)
        return True

    @transaction.atomic
    def finish(self, area, file, day):
        """The file gets its name only while the row is held, so a delete can't miss it."""
        name = f"{area.cell.replace('/', '-')}-{day}.pmtiles"
        size = file.stat().st_size
        if self.save(area, state=AreaState.ready, bytes=size, file=f"areas/{name}"):
            file.replace(self.areas / name)
            self.known.add(name)

    @transaction.atomic
    def save(self, area, **changes):
        """False when somebody removed the area in the meantime."""
        row = Area.objects.select_for_update().filter(pk=area.pk).first()
        if row is None:
            return False
        for field, value in changes.items():
            setattr(row, field, value)
        row.save(update_fields=[*changes, "modified_date"])
        return True


@transaction.atomic
def take_oldest():
    """
    The next area of the queue, or None. The row is held only for this moment, so removing
    an area never waits for its cut.
    """
    area = (
        Area.objects.select_for_update(skip_locked=True)
        .filter(state=AreaState.waiting)
        .order_by("id")
        .first()
    )
    if area:
        area.state = AreaState.cutting
        area.save(update_fields=["state", "modified_date"])
    return area
