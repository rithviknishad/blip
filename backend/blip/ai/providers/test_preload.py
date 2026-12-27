import runpy
import sys
from unittest import mock

from django.conf import settings
from django.test import SimpleTestCase, override_settings

from blip.ai.providers import text_providers

CLAUDE = "blip.ai.providers.claude"


class PreloadTest(SimpleTestCase):
    @override_settings(BLIP_TEXT_PROVIDER="claude")
    def test_the_server_loads_the_chosen_provider_at_its_start(self):
        config = runpy.run_path(str(settings.BASE_DIR / "gunicorn.conf.py"))
        with (
            mock.patch.dict(sys.modules),
            mock.patch("threading.Thread") as thread,
        ):
            sys.modules.pop(CLAUDE, None)
            config["post_worker_init"](worker=None)
            self.assertNotIn(CLAUDE, sys.modules)
            thread.call_args.kwargs["target"]()
            self.assertIn(CLAUDE, sys.modules)
            thread.return_value.start.assert_called_once_with()

    @override_settings(BLIP_TEXT_PROVIDER="off")
    def test_nothing_is_loaded_when_it_is_off(self):
        with mock.patch("blip.utils.providers.import_string") as load:
            text_providers.preload()
        load.assert_not_called()
