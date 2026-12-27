import json
import re
from pathlib import Path
from tempfile import TemporaryDirectory

from django.conf import settings
from django.core.management import CommandError, call_command
from django.db import transaction
from django.test import SimpleTestCase, override_settings
from django.urls import resolve

from blip.contracts.examples import build_examples
from blip.utils.tests.base import BlipAPITestBase
from blip.world.api.viewsets.base import StubMixin

ID = "20000000-0000-4000-8000-000000000001"


def read(name):
    return json.loads((settings.CONTRACTS_DIR / name).read_text())


class ExamplesTest(SimpleTestCase):
    def test_every_example_fits_its_spec(self):
        examples = build_examples()
        files = {path.stem for path in (settings.CONTRACTS_DIR / "examples").glob("*")}
        self.assertEqual(files, {*examples, "index"})
        for name, example in examples.items():
            with self.subTest(name):
                body = read(f"examples/{name}.json")
                spec = type(example).model_validate(body)
                self.assertEqual(spec.model_dump(mode="json"), body)

    def test_the_index_lists_every_route_with_its_spec(self):
        routes = {
            (method.upper(), path): operation
            for path, methods in read("openapi.json")["paths"].items()
            for method, operation in methods.items()
        }
        index = {
            (item["method"], item["path"]): item for item in read("examples/index.json")
        }
        self.assertEqual(set(index), set(routes))
        examples = build_examples()
        for route, item in index.items():
            with self.subTest(route):
                response = routes[route]["responses"][str(item["status"])]
                if item["content_type"] == "application/json":
                    ref = response["content"]["application/json"]["schema"]["$ref"]
                    spec = type(examples[item["operation_id"]]).__name__
                    spec = re.sub(r"ListSpec\[(\w+)ReadSpec\]", r"\1ListSpec", spec)
                    self.assertEqual(ref.rsplit("/", 1)[-1], spec)


class ExportTest(SimpleTestCase):
    def test_check_finds_changed_missing_and_extra_files(self):
        samples = {
            name: (settings.CONTRACTS_DIR / name).read_text()
            for name in ("sample-world.json", "sample-chapter.json")
        }
        with TemporaryDirectory() as temporary:
            folder = Path(temporary)
            for name, text in samples.items():
                (folder / name).write_text(text)
            with override_settings(CONTRACTS_DIR=folder):
                for command, name in (
                    ("export_openapi", "openapi.json"),
                    ("export_examples", "examples/place_list.json"),
                ):
                    with self.assertRaisesMessage(CommandError, name):
                        call_command(command, check=True, verbosity=0)
                    self.assertFalse((folder / name).exists())
                    call_command(command, verbosity=0)
                    call_command(command, check=True, verbosity=0)
                    (folder / name).write_text("{}")
                    with self.assertRaisesMessage(CommandError, name):
                        call_command(command, check=True, verbosity=0)
                (folder / "examples/old.json").write_text("{}")
                with self.assertRaisesMessage(CommandError, "examples/old.json"):
                    call_command("export_examples", check=True, verbosity=0)


class RoutesTest(BlipAPITestBase):
    def send(self, item):
        """
        An error marks the transaction it happens in to be rolled back. Each request gets
        its own, as in production, so the mark does not land on the test's.
        """
        url = item["path"].replace("{id}", ID)
        with transaction.atomic():
            return self.command(item["method"].lower(), url, {})

    def test_a_route_says_that_it_is_not_built_only_while_it_is_a_stub(self):
        for item in read("examples/index.json"):
            view = resolve(item["path"].replace("{id}", ID)).func
            with self.subTest(item["operation_id"]):
                response = self.send(item)
                if issubclass(view.cls, StubMixin):
                    self.assert_error(response, 501, "not_implemented")
                else:
                    self.assertNotEqual(response.status_code, 501)

    def test_every_route_but_signing_in_needs_a_token(self):
        self.sign_out()
        for item in read("examples/index.json"):
            if item["operation_id"] not in ("auth_login", "auth_token_refresh"):
                with self.subTest(item["operation_id"]):
                    self.assert_error(self.send(item), 401, "not_authenticated")
