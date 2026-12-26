"""The program beside the API, with a stand-in for `pmtiles`."""

import json
import os
import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

import requests
from django.core.management import CommandError, call_command
from django.db import connection, transaction
from django.test import TransactionTestCase, override_settings
from django.urls import reverse

from blip.area import cutter, planet
from blip.area.models import Area
from blip.users.models import User
from blip.utils.tests.base import BlipAPITestBase

BUILDS = [
    {"key": "20230918.pmtiles", "version": "0.0.0"},
    {"key": "20261224.pmtiles", "version": "4.15.2"},
    {"key": "20261226.pmtiles", "version": "4.15.2"},
    {"key": "20261225.pmtiles", "version": "4.15.2"},
    {"key": "20270101.pmtiles", "version": "5.0.0"},
    {"key": "../secret.pmtiles", "version": "4.15.2"},
]
CELL = "10/728/483"
FILE = "areas/10-728-483-20261226.pmtiles"

# Says what the real program says, word for word. `plan.json` beside it changes what it
# does, and `calls.json` lists how it was called.
STAND_IN = """#!{python} -I
import json, pathlib, sys
here = pathlib.Path(__file__).parent
plan = json.loads((here / "plan.json").read_text())
calls = json.loads((here / "calls.json").read_text()) + [sys.argv[1:]]
(here / "calls.json").write_text(json.dumps(calls))
command, *args = sys.argv[1:]
if command == "verify":
    whole = pathlib.Path(args[0]).read_bytes().startswith(b"PMTiles")
    sys.exit(0 if whole else 1)
source, file = args[:2]
day = source.rsplit("/", 1)[-1].removesuffix(".pmtiles")
if day in plan.get("gone", []):
    print("main.go:185: Failed to extract, Failed to create range reader for", source, "HTTP error: 404")
    sys.exit(1)
if plan.get("broken", 0) >= sum(call[0] == "extract" for call in calls):
    print("main.go:185: Failed to extract", *args, "dial tcp: connect: connection refused")
    sys.exit(1)
if "--dry-run" not in args:
    pathlib.Path(file).write_bytes(plan.get("holds", "PMTiles and " + day).encode())
    if plan.get("full"):
        print("main.go:185: Failed to extract, write", file, "no space left on device")
        sys.exit(1)
print("Extract transferred 7.0 MB (overfetch 0.05) for an archive size of", plan.get("size", "6.1 MB"))
"""


class StandIn:
    """The program, its folder of the map, and a source with a list of builds."""

    def __init__(self, test):
        folder = TemporaryDirectory()
        test.addCleanup(folder.cleanup)
        self.map = Path(folder.name) / "map"
        self.bin = Path(folder.name) / "bin"
        self.map.mkdir()
        self.bin.mkdir()
        program = self.bin / "pmtiles"
        program.write_text(STAND_IN.format(python=sys.executable))
        program.chmod(0o755)
        self.plan()
        self.answer = Mock(json=Mock(return_value=BUILDS))
        self.clock = Mock(wraps=time, sleep=Mock())
        path = f"{self.bin}{os.pathsep}{os.environ['PATH']}"
        for change in (
            override_settings(BLIP_MAP_FOLDER=str(self.map)),
            patch.dict(os.environ, {"PATH": path}),
            patch("blip.area.planet.requests.get", return_value=self.answer),
            patch("blip.area.planet.time", self.clock),
        ):
            change.enable() if hasattr(change, "enable") else change.start()
            test.addCleanup(getattr(change, "disable", None) or change.stop)

    def plan(self, **plan):
        (self.bin / "plan.json").write_text(json.dumps(plan))
        (self.bin / "calls.json").write_text("[]")

    def calls(self, command="extract"):
        calls = json.loads((self.bin / "calls.json").read_text())
        return [args for name, *args in calls if name == command]

    def files(self):
        return sorted(
            str(path.relative_to(self.map))
            for path in self.map.rglob("*")
            if path.is_file()
        )


class CutAreasTest(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        self.stand_in = StandIn(self)
        (self.stand_in.map / "world.pmtiles").write_text("the world")

    def create_area(self, **kwargs):
        return Area.objects.create(**{"owner": self.user, "cell": CELL} | kwargs)

    def run_once(self):
        """The lines it logs. None of them may say which area it is about."""
        with self.assertLogs("blip.area", "INFO") as logged:
            planet.logger.info("start")  # assertLogs fails when there is none
            call_command("cut_areas", once=True)
        text = "\n".join(logged.output)
        for secret in ("728", "483", "Harbour", "76.2", "9.79", ".pmtiles"):
            self.assertNotIn(secret, text)
        return text

    def assert_failed(self, area, error):
        area.refresh_from_db()
        self.assertEqual((area.state, area.error), ("failed", error))
        self.assertEqual((area.bytes, area.file), (0, None))
        self.assertEqual(self.stand_in.files(), ["world.pmtiles"])

    # The queue

    def test_an_area_is_cut_out_of_the_newest_build(self):
        area = self.create_area(name="Harbour city")
        self.run_once()
        area.refresh_from_db()
        self.assertEqual((area.state, area.error), ("ready", None))
        self.assertEqual(area.file, FILE)
        self.assertEqual(area.bytes, len("PMTiles and 20261226"))
        self.assertEqual(self.stand_in.files(), [FILE, "world.pmtiles"])

        plan, cut = self.stand_in.calls()
        self.assertEqual(plan, [*cut, "--dry-run"])
        source, file, *options = cut
        self.assertEqual(source, "https://build.protomaps.com/20261226.pmtiles")
        self.assertEqual(Path(file).parent, self.stand_in.map / "areas")
        self.assertRegex(Path(file).name, cutter.NEW_FILE)
        self.assertEqual(
            options,
            [
                "--minzoom=6",
                "--maxzoom=15",
                "--bbox=75.93760,9.79578,76.28896,10.14183",
            ],
        )
        self.assertEqual(self.stand_in.calls("verify"), [[file]])

    def test_the_oldest_goes_first_and_one_at_a_time(self):
        cells = ["10/1/1", "10/1/2", "10/1/3"]
        for cell in cells:
            self.create_area(cell=cell)
        seen = []
        run = planet.pmtiles

        def watched(*args, **kwargs):
            states = Area.objects.order_by("id").values_list("state", flat=True)
            seen.append(list(states))
            return run(*args, **kwargs)

        with patch("blip.area.planet.pmtiles", watched):
            for _ in cells:
                self.run_once()
        self.assertEqual(
            seen[::3],  # each cut runs the program three times
            [
                ["cutting", "waiting", "waiting"],
                ["ready", "cutting", "waiting"],
                ["ready", "ready", "cutting"],
            ],
        )
        self.assertEqual(seen[::3], seen[2::3])
        self.assertEqual(Area.objects.filter(state="ready").count(), 3)
        self.stand_in.plan()
        self.run_once()
        self.assertEqual(self.stand_in.calls(), [])

    def test_an_area_that_was_being_cut_at_a_restart_is_cut_again(self):
        area = self.create_area(state="cutting")
        piece = self.stand_in.map / "areas" / f".new-{'0' * 32}.pmtiles"
        piece.parent.mkdir()
        piece.write_text("half")
        self.run_once()
        area.refresh_from_db()
        self.assertEqual((area.state, area.file), ("ready", FILE))
        # It could belong to a cut that still runs, so it goes when it is an hour old.
        self.assertTrue(piece.exists())
        an_hour_ago = time.time() - 3601
        os.utime(piece, (an_hour_ago, an_hour_ago))
        self.run_once()
        self.assertEqual(self.stand_in.files(), [FILE, "world.pmtiles"])

    def test_an_area_whose_file_is_lost_is_cut_again(self):
        area = self.create_area(
            state="ready", file="areas/10-728-483-20261224.pmtiles", bytes=5
        )
        kept = self.create_area(
            cell="10/1/1", state="ready", file="areas/kept", bytes=5
        )
        (self.stand_in.map / "areas").mkdir()
        (self.stand_in.map / "areas/kept").write_text("map")
        self.assertIn("Areas have lost their file: 1", self.run_once())
        area.refresh_from_db()
        self.assertEqual((area.state, area.file), ("ready", FILE))
        self.assertGreater(area.bytes, 5)
        kept.refresh_from_db()
        self.assertEqual((kept.state, kept.file), ("ready", "areas/kept"))

    # Limits

    def test_too_big(self):
        area = self.create_area()
        self.stand_in.plan(size="151 MB")
        self.run_once()
        self.assert_failed(area, "too_big")
        self.assertEqual(len(self.stand_in.calls()), 1)  # nothing was downloaded

    @override_settings(BLIP_AREA_MAX_MB=0)
    def test_bigger_than_it_said(self):
        area = self.create_area()
        self.stand_in.plan(size="0 B")
        self.run_once()
        self.assert_failed(area, "too_big")
        self.assertEqual(len(self.stand_in.calls()), 2)

    @override_settings(BLIP_AREA_TOTAL_MB=100)
    def test_no_space_below_the_limit(self):
        self.create_area(cell="10/1/1", state="ready", bytes=94_000_000)
        area = self.create_area()
        self.run_once()
        self.assert_failed(area, "no_space")

    def test_no_space_on_the_disk(self):
        area = self.create_area()
        usage = Mock(free=6_000_000)
        with patch("blip.area.cutter.shutil.disk_usage", return_value=usage):
            self.run_once()
        self.assert_failed(area, "no_space")

    def test_the_disk_fills_up_during_the_cut(self):
        area = self.create_area()
        self.stand_in.plan(full=True)
        self.run_once()
        self.assert_failed(area, "no_space")
        self.assertEqual(self.stand_in.clock.sleep.call_count, 0)

    # The source

    def test_a_build_that_is_gone_makes_way_for_the_one_before(self):
        area = self.create_area()
        self.stand_in.plan(gone=["20261226", "20261225"])
        self.run_once()
        area.refresh_from_db()
        self.assertEqual(area.file, "areas/10-728-483-20261224.pmtiles")
        self.assertEqual(self.stand_in.clock.sleep.call_count, 0)

    def test_no_build_is_left(self):
        area = self.create_area()
        self.stand_in.plan(gone=["20261226", "20261225", "20261224"])
        self.run_once()
        self.assert_failed(area, "source_unavailable")

    def test_network_trouble_is_tried_three_times(self):
        area = self.create_area()
        self.stand_in.plan(broken=2)
        self.assertEqual(self.run_once().count("connection refused"), 2)
        area.refresh_from_db()
        self.assertEqual(area.state, "ready")
        pauses = [call.args[0] for call in self.stand_in.clock.sleep.call_args_list]
        self.assertEqual(pauses, [5, 20])

        Area.objects.all().delete()
        area = self.create_area()
        self.stand_in.plan(broken=3)
        self.run_once()
        area.refresh_from_db()
        self.assertEqual((area.state, area.error), ("failed", "source_unavailable"))
        self.assertEqual(len(self.stand_in.calls()), 3)

    def test_a_list_of_builds_that_does_not_answer(self):
        area = self.create_area()
        broken = [
            Mock(side_effect=requests.ConnectionError("https://secret.example")),
            Mock(side_effect=requests.HTTPError("500")),
        ]
        for problem in broken:
            with self.subTest(problem):
                Area.objects.update(state="waiting")
                self.stand_in.answer.raise_for_status = problem
                self.assertNotIn("secret.example", self.run_once())
                self.assert_failed(area, "source_unavailable")
        self.stand_in.answer.raise_for_status = Mock()
        for wrong in (
            {},
            {"a": 1},
            [1],
            [{"key": 1, "version": "4"}],
            [{"version": 4}],
            [],
        ):
            with self.subTest(wrong):
                Area.objects.update(state="waiting")
                self.stand_in.answer.json.return_value = wrong
                self.run_once()
                self.assert_failed(area, "source_unavailable")

    def test_a_file_that_does_not_open_is_not_kept(self):
        area = self.create_area()
        self.stand_in.plan(holds="<html>")
        self.run_once()
        self.assert_failed(area, "source_unavailable")

    @override_settings(BLIP_AREA_MAX_MINUTES=0)
    def test_a_cut_that_takes_too_long(self):
        area = self.create_area()
        self.run_once()
        self.assert_failed(area, "source_unavailable")
        self.assertEqual(self.stand_in.clock.sleep.call_count, 0)

    def test_a_failed_area_can_be_asked_for_again(self):
        area = self.create_area()
        self.stand_in.plan(size="151 MB")
        self.run_once()
        self.stand_in.plan()
        self.run_once()
        self.assertEqual(self.stand_in.calls(), [])  # not by itself
        self.client.post(reverse("area-list"), {"cell": CELL}, format="json")
        self.run_once()
        area.refresh_from_db()
        self.assertEqual((area.state, area.error, area.file), ("ready", None, FILE))

    # Removing

    def test_the_file_goes_after_its_row(self):
        area = self.create_area()
        other = self.create_area(owner=self.create_user(username="other"))
        program = cutter.Cutter()
        program.start()
        with self.assertLogs("blip.area", "INFO"):
            self.assertTrue(program.step())
            self.assertTrue(program.step())
            for owner in (self.user, other.owner):
                # The file stays as long as somebody has the area.
                self.assertEqual(self.stand_in.files(), [FILE, "world.pmtiles"])
                self.client.force_authenticate(owner)
                mine = area if owner == self.user else other
                url = reverse("area-detail", kwargs={"id": mine.external_id})
                self.assertEqual(self.client.delete(url).status_code, 204)
                self.assertFalse(program.step())
        self.assertEqual(self.stand_in.files(), ["world.pmtiles"])

    def test_an_area_that_is_removed_during_its_cut(self):
        self.create_area()
        run = planet.pmtiles

        def removed(*args, **kwargs):
            Area.objects.all().delete()
            return run(*args, **kwargs)

        with patch("blip.area.planet.pmtiles", removed):
            self.run_once()
        self.assertEqual(self.stand_in.files(), ["world.pmtiles"])
        self.assertFalse(Area.objects.exists())

    def test_files_without_a_row_go_at_the_start_and_nothing_else_does(self):
        folder = self.stand_in.map
        (folder / "areas").mkdir()
        old = {
            "city.pmtiles",
            "10-1-2-20261224.pmtiles",  # not in the folder of the areas
            "areas/notes.txt",
            "areas/my-town.pmtiles",
            "areas/10-1-1-20261224.pmtiles",
            "areas/10-1-2-20261224.pmtiles",
        }
        for name in old:
            (folder / name).write_text("map")
            os.utime(folder / name, (time.time() - 3601,) * 2)
        (folder / "areas/10-1-3-20261224.pmtiles").write_text("made just now")
        self.create_area(
            cell="10/1/1", state="ready", file="areas/10-1-1-20261224.pmtiles"
        )
        self.run_once()
        self.assertEqual(
            set(self.stand_in.files()),
            old - {"areas/10-1-2-20261224.pmtiles"}
            | {"areas/10-1-3-20261224.pmtiles", "world.pmtiles"},
        )

    # The world

    def test_the_world_is_made_once(self):
        world = self.stand_in.map / "world.pmtiles"
        world.unlink()
        self.stand_in.plan(broken=3)
        self.run_once()
        self.assertEqual(self.stand_in.files(), [])
        self.stand_in.plan()
        self.run_once()
        self.assertEqual(world.read_text(), "PMTiles and 20261226")
        (plan, cut) = self.stand_in.calls()
        self.assertEqual(cut[2:], ["--maxzoom=5"])
        self.assertEqual(plan, [*cut, "--dry-run"])
        self.stand_in.plan()
        self.run_once()
        self.assertEqual(self.stand_in.calls(), [])

    def test_a_missing_world_does_not_hold_up_the_areas(self):
        (self.stand_in.map / "world.pmtiles").unlink()
        self.create_area()
        self.create_area(cell="10/1/1")
        self.stand_in.plan(broken=3)
        program = cutter.Cutter()
        program.start()
        with self.assertLogs("blip.area", "WARNING"):
            self.assertTrue(program.step())
        # The world waits a while for its next try, and the next area does not.
        self.assertTrue(program.step())
        self.assertEqual(self.stand_in.files(), ["areas/10-1-1-20261226.pmtiles", FILE])

    # A wrong installation

    def test_it_says_what_is_missing(self):
        with (
            override_settings(BLIP_MAP_FOLDER=str(self.stand_in.map / "nowhere")),
            self.assertRaisesMessage(CommandError, "No such file or directory"),
        ):
            call_command("cut_areas", once=True)
        with (
            patch.dict(os.environ, {"PATH": ""}),
            self.assertRaisesMessage(CommandError, "pmtiles is missing"),
        ):
            call_command("cut_areas", once=True)

    def test_an_error_does_not_name_the_file(self):
        self.create_area()
        blocked = OSError(30, "Read-only file system", f"/srv/tiles/{FILE}")
        with (
            patch.object(Path, "replace", side_effect=blocked),
            self.assertRaises(CommandError) as raised,
        ):
            call_command("cut_areas", once=True)
        self.assertIn("Read-only file system", str(raised.exception))
        self.assertNotIn("728", str(raised.exception))
        self.assertTrue(raised.exception.__suppress_context__)


class QueueTest(TransactionTestCase):
    def test_an_area_that_somebody_holds_is_passed_over(self):
        owner = User.objects.create(username="owner")
        first, second = (
            Area.objects.create(owner=owner, cell=cell) for cell in ("10/1/1", "10/1/2")
        )
        other = connection.copy()
        self.addCleanup(other.close)
        other.set_autocommit(False)
        with other.cursor() as cursor:
            cursor.execute(
                "SELECT 1 FROM area_area WHERE id = %s FOR UPDATE", [first.pk]
            )
            with transaction.atomic():
                self.assertEqual(cutter.take_oldest(), second)
            self.assertIsNone(cutter.take_oldest())
        other.rollback()
        self.assertEqual(cutter.take_oldest(), first)
