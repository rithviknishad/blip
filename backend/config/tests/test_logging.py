import logging

from django.test import SimpleTestCase


class LoggingTest(SimpleTestCase):
    def test_the_http_library_cannot_log_an_address(self):
        logger = logging.getLogger("urllib3.connection")
        self.assertFalse(logger.isEnabledFor(logging.ERROR))
