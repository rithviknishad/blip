from unittest.mock import patch
from uuid import uuid4

from django.test import override_settings
from django.urls import reverse

from blip.area.models import Area
from blip.place_search.providers.base import SearchAnswer
from blip.place_search.providers.fake import FakePlaceSearchProvider
from blip.place_search.spec import PlaceSearchResultSpec
from blip.utils.tests.base import BlipAPITestBase
from blip.world.models import Event

CELL = "10/728/483"


class AreaAPITest(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        self.list_url = reverse("area-list")

    def detail_url(self, area):
        return reverse("area-detail", kwargs={"id": area.external_id})

    def create_area(self, **kwargs):
        return Area.objects.create(**{"owner": self.user, "cell": CELL} | kwargs)

    def ask(self, **body):
        return self.client.post(self.list_url, body, format="json")

    # Ask

    def test_asking_puts_an_area_in_the_queue_without_an_event(self):
        response = self.ask(cell=CELL, name="  Harbour city ")
        self.assertEqual(response.status_code, 200, response.data)
        area = Area.objects.get()
        self.assertEqual(
            response.data,
            {
                "id": str(area.external_id),
                "cell": CELL,
                "name": "Harbour city",
                "state": "waiting",
                "error": None,
                "bytes": 0,
                "file": None,
                "is_home": False,
                "created_date": response.data["created_date"],
                "modified_date": response.data["modified_date"],
            },
        )
        self.assertEqual(area.owner, self.user)
        self.assertFalse(Event.objects.exists())

    def test_the_name_can_be_left_out(self):
        self.assertEqual(self.ask(cell=CELL).data["name"], "")

    def test_asking_twice_gives_the_same_area_as_it_is(self):
        for state in ("waiting", "cutting", "ready"):
            with self.subTest(state):
                Area.objects.all().delete()
                area = self.create_area(name="Harbour city", state=state)
                before = self.client.get(self.list_url).data["results"][0]
                response = self.ask(cell=CELL, name="Another name")
                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual(response.data, before)
                self.assertEqual(Area.objects.get(), area)

    def test_asking_for_a_failed_area_tries_again(self):
        area = self.create_area(state="failed", error="too_big", name="Harbour city")
        response = self.ask(cell=CELL)
        self.assertEqual(response.data["id"], str(area.external_id), response.data)
        self.assertEqual(response.data["state"], "waiting")
        self.assertIsNone(response.data["error"])
        self.assertEqual(response.data["name"], "Harbour city")

    def test_validation(self):
        cases = [
            ({}, ["cell"]),
            ({"cell": None}, ["cell"]),
            ({"cell": 10}, ["cell"]),
            ({"cell": "10/1024/0"}, ["cell"]),
            ({"cell": "11/3/4"}, ["cell"]),
            ({"cell": "../../etc"}, ["cell"]),
            ({"cell": CELL, "name": "x" * 121}, ["name"]),
            ({"cell": CELL, "name": None}, ["name"]),
            ({"cell": CELL, "id": str(uuid4())}, ["id"]),
            ({"cell": CELL, "is_home": True}, ["is_home"]),
            ({"cell": CELL, "latitude": 9.97}, ["latitude"]),
        ]
        for body, loc in cases:
            with self.subTest(body):
                self.assert_error(self.ask(**body), 400, "validation_error", loc)
        self.assertFalse(Area.objects.exists())

    @override_settings(BLIP_AREA_MAX_COUNT=2)
    def test_there_is_a_limit_to_how_many(self):
        self.create_area(cell="10/1/1", state="failed", error="too_big")
        self.create_area(cell="10/1/2")
        self.assert_error(self.ask(cell="10/1/3"), 409, "area_limit")
        # Those that are there already are not one more.
        for cell in ("10/1/1", "10/1/2"):
            self.assertEqual(self.ask(cell=cell).data["state"], "waiting")

    @override_settings(BLIP_AREA_TOTAL_MB=100)
    def test_there_is_a_limit_to_the_space(self):
        self.create_area(cell="10/1/1", state="ready", bytes=99_000_000)
        self.assertEqual(self.ask(cell="10/1/2").status_code, 200)
        self.create_area(cell="10/1/3", state="ready", bytes=1_000_000)
        self.assert_error(self.ask(cell="10/1/4"), 409, "area_limit")

    # Ask by name

    def ask_by_name(self, name, found=()):
        """`found` is what the public map answers: a name, a latitude and a longitude."""
        results = [
            PlaceSearchResultSpec(
                name=title,
                address="Portugal",
                latitude=latitude,
                longitude=longitude,
                category="other",
                osm_id="relation/1",
            )
            for title, latitude, longitude in found
        ]
        with patch.object(
            FakePlaceSearchProvider,
            "search",
            return_value=SearchAnswer(results=results, complete=True),
        ) as self.search:
            url = reverse("area-by-name")
            return self.client.post(url, {"name": name}, format="json")

    LISBON = ("Lisbon", 38.7223, -9.1393)
    LISBON_CELLS = ("10/486/392", "10/485/392", "10/486/391", "10/485/391")

    def test_a_city_by_its_name(self):
        self.create_place(name="Lisbon")
        self.create_area(cell="10/485/392", name="Old", state="ready")
        response = self.ask_by_name(
            " Lisbon, Portugal ", [self.LISBON, ("Lisbon", 44.0, -70.1)]
        )
        self.assertEqual(response.status_code, 200, response.data)
        # What was found, and nothing about areas: not that one was there already.
        self.assertEqual(response.data, {"name": "Lisbon", "address": "Portugal"})
        # Anywhere in the world, and not near the places of the user.
        self.search.assert_called_once_with("Lisbon, Portugal", None)
        areas = Area.objects.order_by("id").values_list("cell", "name", "state")
        middle, *around = self.LISBON_CELLS
        self.assertEqual(
            list(areas),
            [
                (around[0], "Old", "ready"),
                (middle, "Lisbon", "waiting"),
                *((cell, "Lisbon", "waiting") for cell in around[1:]),
            ],
        )

    def test_a_name_that_the_public_map_does_not_know(self):
        # A saved place is not looked at, because the answer would say where it is.
        self.create_place(name="My shed")
        self.assert_error(self.ask_by_name("My shed"), 404, "object_not_found")
        self.assertFalse(Area.objects.exists())

    def test_a_name_is_all_that_it_takes(self):
        url = reverse("area-by-name")
        for body, loc in (
            ({}, ["name"]),
            ({"name": " x "}, ["name"]),
            ({"name": "x" * 121}, ["name"]),
            ({"name": "Lisbon", "cell": CELL}, ["cell"]),
        ):
            with self.subTest(body):
                response = self.client.post(url, body, format="json")
                self.assert_error(response, 400, "validation_error", loc)

    @override_settings(BLIP_AREA_MAX_COUNT=2)
    def test_the_limit_holds_for_a_name_too(self):
        self.create_area()
        # One fits, and it is the one in the middle.
        self.assertEqual(self.ask_by_name("Lisbon", [self.LISBON]).status_code, 200)
        cells = Area.objects.order_by("id").values_list("cell", flat=True)
        self.assertEqual(list(cells), [CELL, self.LISBON_CELLS[0]])
        rome = ("Rome", 41.8933, 12.4829)
        self.assert_error(self.ask_by_name("Rome", [rome]), 409, "area_limit")

    def test_a_long_name_is_cut(self):
        response = self.ask_by_name("Long", [("x" * 300, 41.8933, 12.4829)])
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(Area.objects.get().name, "x" * 120)

    # Read, change and remove

    def test_the_list_is_newest_first(self):
        for cell in ("10/1/1", "10/1/2", "10/1/3"):
            self.create_area(cell=cell)
        response = self.client.get(self.list_url)
        self.assertEqual(response.data["count"], 3)
        self.assertEqual(
            [area["cell"] for area in response.data["results"]],
            ["10/1/3", "10/1/2", "10/1/1"],
        )

    def test_the_name_and_the_home_area_can_change(self):
        area = self.create_area(state="ready", bytes=5, file="areas/a.pmtiles")
        url = self.detail_url(area)
        response = self.client.patch(url, {"name": "Harbour city"}, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["name"], "Harbour city")
        self.assertFalse(response.data["is_home"])
        response = self.client.patch(url, {"is_home": True}, format="json")
        self.assertTrue(response.data["is_home"])
        self.assertEqual(response.data["name"], "Harbour city")
        self.assertEqual(response.data["bytes"], 5)
        # The program owns these.
        for field in ("cell", "state", "error", "bytes", "file"):
            with self.subTest(field):
                response = self.client.patch(url, {field: None}, format="json")
                self.assert_error(response, 400, "validation_error", [field])

    def test_a_removed_area_is_really_gone(self):
        area = self.create_area(state="cutting")
        response = self.client.delete(self.detail_url(area))
        self.assertEqual(response.status_code, 204)
        self.assertFalse(Area.all_objects.exists())
        self.assertFalse(Event.objects.exists())
        self.assertEqual(self.ask(cell=CELL).data["state"], "waiting")

    def test_the_home_area_can_not_be_removed(self):
        area = self.create_area(is_home=True)
        response = self.client.delete(self.detail_url(area))
        self.assert_error(response, 400, "validation_error")
        area.refresh_from_db()
        self.client.patch(self.detail_url(area), {"is_home": False}, format="json")
        self.assertEqual(self.client.delete(self.detail_url(area)).status_code, 204)

    # Other people

    def test_the_area_of_another_owner_does_not_exist_here(self):
        other = self.create_user(username="other")
        area = self.create_area(owner=other, name="Private")
        self.assertEqual(self.client.get(self.list_url).data["count"], 0)
        url = self.detail_url(area)
        response = self.client.patch(url, {"name": "Mine"}, format="json")
        self.assert_error(response, 404, "object_not_found")
        self.assert_error(self.client.delete(url), 404, "object_not_found")
        # The same cell is an area of its own for each of them.
        response = self.ask(cell=CELL)
        self.assertNotEqual(response.data["id"], str(area.external_id))
        self.assertEqual(response.data["name"], "")
        area.refresh_from_db()
        self.assertEqual(area.name, "Private")

    def test_signed_out(self):
        self.sign_out()
        self.assert_error(self.ask(cell=CELL), 401, "not_authenticated")
        response = self.ask_by_name("Lisbon", [self.LISBON])
        self.assert_error(response, 401, "not_authenticated")
