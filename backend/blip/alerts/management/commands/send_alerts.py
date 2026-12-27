import logging
import signal
import sys
import time

from django.core.management.base import BaseCommand
from django.db import InterfaceError, OperationalError, connection

from blip.alerts.sender import Sender
from blip.area.management.commands.cut_areas import wait_for_the_tables

logger = logging.getLogger(__name__)

IDLE_SECONDS = 2


class Command(BaseCommand):
    help = (
        "Sends the alerts of the plan to the user's devices, each in the minute it is "
        "due. Runs beside the API until it is stopped."
    )
    requires_system_checks = []
    resting = stopping = False

    def add_arguments(self, parser):
        parser.add_argument(
            "--once",
            action="store_true",
            help="Send what is due now, and stop. For tests.",
        )

    def handle(self, *args, once, **options):
        if not once:
            # As the first process of a container, it would not stop without this.
            signal.signal(signal.SIGTERM, self.stop)
        wait_for_the_tables()
        sender = Sender()
        if once:
            sender.step()
            return
        logger.info("Ready to send alerts.")
        while True:
            try:
                sender.step()
            except (OperationalError, InterfaceError):
                # Without the error itself: it can hold the values of a row.
                logger.warning("The database does not answer. Trying again.")
                connection.close()
            self.rest()

    def stop(self, *_):
        """What is on its way goes out first: it is marked as sent already."""
        self.stopping = True
        if self.resting:
            sys.exit(0)

    def rest(self):
        self.resting = True
        if self.stopping:
            sys.exit(0)
        time.sleep(IDLE_SECONDS)
        self.resting = False
