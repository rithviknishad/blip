import logging
import shutil
import signal
import sys
import time

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import OperationalError, connection
from django.db.migrations.executor import MigrationExecutor

from blip.area.cutter import Cutter

logger = logging.getLogger(__name__)

IDLE_SECONDS = 2


class Command(BaseCommand):
    help = (
        "Cuts the world map and the areas that somebody asked for out of the planet, one "
        "at a time, and removes the files of areas that are gone. Runs beside the API "
        "until it is stopped, and needs the program `pmtiles`."
    )
    requires_system_checks = []

    def add_arguments(self, parser):
        parser.add_argument(
            "--once",
            action="store_true",
            help="Do one round, with at most one area, and stop. For tests.",
        )

    def handle(self, *args, once, **options):
        if not once:
            # As the first process of a container, it would not stop without this.
            signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
        if not shutil.which("pmtiles"):
            msg = "The program pmtiles is missing. The image of the API has it."
            raise CommandError(msg)
        wait_for_the_tables()
        cutter = Cutter()
        try:
            cutter.start()
            while True:
                had_work = cutter.step()
                if once:
                    break
                if not had_work:
                    time.sleep(IDLE_SECONDS)
        except OSError as error:
            # Without the error itself: it can name a file, and so a cell.
            msg = f"{settings.BLIP_MAP_FOLDER} can't be used: {error.strerror}."
            raise CommandError(msg) from None


def wait_for_the_tables():
    """The API makes them when it starts, which can be later than this."""
    if tables_are_ready():
        return
    logger.info("Waiting for the database and its tables.")
    while not tables_are_ready():
        time.sleep(IDLE_SECONDS)


def tables_are_ready():
    try:
        executor = MigrationExecutor(connection)
        return not executor.migration_plan(executor.loader.graph.leaf_nodes())
    except OperationalError:
        return False
