from uuid import uuid4

from django.urls import reverse

from blip.utils.tests.base import BlipAPITestBase
from blip.world.models import Event, Place


class PlaceAPITest(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        self.list_url = reverse("place-list")
        self.payload = {
            "name": "Spice market",
            "latitude": 9.95835,
            "longitude": 76.25918,
            "source": "osm",
        }

    def detail_url(self, place):
        return reverse("place-detail", kwargs={"id": place.external_id})

    # Create

    def test_create_fills_in_the_defaults(self):
        response = self.command("post", self.list_url, self.payload)
        self.assertEqual(response.status_code, 200, response.data)
        place = Place.objects.get()
        self.assertEqual(
            response.data,
            {
                **self.payload,
                "id": str(place.external_id),
                "aliases": [],
                "arrival_radius_m": 100,
                "category": "other",
                "opening_rules": [],
                "notes": "",
                "created_date": response.data["created_date"],
                "modified_date": response.data["modified_date"],
            },
        )
        self.assertEqual(place.owner, self.user)
        self.assertEqual(place.created_by, self.user)
        self.assertEqual(place.updated_by, self.user)

    def test_create_keeps_every_field_and_the_clients_id(self):
        payload = {
            "id": str(uuid4()),
            **self.payload,
            "name": "  Spice market ",
            "aliases": ["market", "stall"],
            "arrival_radius_m": 120,
            "category": "work",
            "opening_rules": [{"days": [6, 1, 1], "open": "22:00", "close": "02:00"}],
            "notes": "Ask for the back room",
        }
        response = self.command("post", self.list_url, payload)
        self.assertEqual(response.status_code, 200, response.data)
        expected = {
            **payload,
            "name": "Spice market",
            "opening_rules": [{"days": [1, 6], "open": "22:00", "close": "02:00"}],
        }
        read = self.client.get(self.detail_url(Place.objects.get())).data
        self.assertEqual(read, response.data)
        self.assertEqual({key: read[key] for key in expected}, expected)

    def test_create_rounds_a_position_to_six_decimals(self):
        payload = {**self.payload, "latitude": 9.958351234567}
        response = self.command("post", self.list_url, payload)
        self.assertEqual(response.data["latitude"], 9.958351, response.data)

    def test_create_refuses_an_id_that_was_ever_used(self):
        place = self.create_place()
        place.delete()
        payload = {**self.payload, "id": str(place.external_id)}
        response = self.command("post", self.list_url, payload)
        self.assert_error(response, 400, "validation_error", ["id"])

    def test_create_validation(self):
        rule = {"days": [1], "open": "08:00", "close": "18:00"}
        cases = [
            ({"name": " "}, ["name"]),
            ({"name": "x" * 121}, ["name"]),
            ({"name": None}, ["name"]),
            ({"aliases": ["x"] * 11}, ["aliases"]),
            ({"latitude": 90.1}, ["latitude"]),
            ({"longitude": -180.1}, ["longitude"]),
            ({"arrival_radius_m": 19}, ["arrival_radius_m"]),
            ({"arrival_radius_m": 1001}, ["arrival_radius_m"]),
            ({"category": "secret lair"}, ["category"]),
            ({"source": "guess"}, ["source"]),
            ({"opening_rules": [{**rule, "days": []}]}, ["opening_rules", 0, "days"]),
            (
                {"opening_rules": [{**rule, "days": [8]}]},
                ["opening_rules", 0, "days", 0],
            ),
            (
                {"opening_rules": [{**rule, "open": "24:00"}]},
                ["opening_rules", 0, "open"],
            ),
            ({"title": "Wrong name"}, ["title"]),
            ({"created_date": "2026-12-26T00:00:00Z"}, ["created_date"]),
        ]
        for change, loc in cases:
            with self.subTest(change):
                response = self.command(
                    "post", self.list_url, {**self.payload, **change}
                )
                self.assert_error(response, 400, "validation_error", loc)
        for name in self.payload:
            with self.subTest(missing=name):
                payload = {k: v for k, v in self.payload.items() if k != name}
                response = self.command("post", self.list_url, payload)
                self.assert_error(response, 400, "validation_error", [name])
        self.assertFalse(Place.objects.exists())
        self.assertFalse(Event.objects.exists())

    # Read

    def test_list_is_newest_first_and_in_pages(self):
        places = [self.create_place(name=f"Place {i}") for i in range(3)]
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["count"], 3)
        self.assertEqual(
            [place["id"] for place in response.data["results"]],
            [str(place.external_id) for place in reversed(places)],
        )
        page = self.client.get(self.list_url, {"limit": 1, "offset": 1}).data
        self.assertEqual(page["count"], 3)
        self.assertEqual([place["name"] for place in page["results"]], ["Place 1"])

    def test_list_does_not_query_per_place(self):
        for _ in range(3):
            self.create_place()
        # One count and one page, inside the savepoint of the request.
        with self.assertNumQueries(4):
            self.client.get(self.list_url)

    def test_retrieve_unknown(self):
        url = reverse("place-detail", kwargs={"id": uuid4()})
        self.assert_error(self.client.get(url), 404, "object_not_found")

    # Update

    def test_update_changes_only_what_was_sent(self):
        place = self.create_place(aliases=["jetty"], category="transport", notes="Hi")
        before = self.client.get(self.detail_url(place)).data
        response = self.command("patch", self.detail_url(place), {"name": "New jetty"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data,
            {
                **before,
                "name": "New jetty",
                "modified_date": response.data["modified_date"],
            },
        )
        self.assertGreater(response.data["modified_date"], before["modified_date"])
        self.assertEqual(self.client.get(self.detail_url(place)).data, response.data)

    def test_update_can_go_back_to_a_default(self):
        """Care loses these, because it skips values that equal the default."""
        rule = {"days": [1], "open": "08:00", "close": "18:00"}
        place = self.create_place(
            aliases=["jetty"],
            arrival_radius_m=300,
            category="transport",
            opening_rules=[rule],
            notes="Hi",
        )
        defaults = {
            "aliases": [],
            "arrival_radius_m": 100,
            "category": "other",
            "opening_rules": [],
            "notes": "",
        }
        self.command("patch", self.detail_url(place), defaults)
        read = self.client.get(self.detail_url(place)).data
        self.assertEqual({key: read[key] for key in defaults}, defaults)

    def test_update_validation(self):
        place = self.create_place()
        cases = [
            ({"name": None}, ["name"]),
            ({"notes": None}, ["notes"]),
            ({"latitude": 91}, ["latitude"]),
            ({"nme": "Typo"}, ["nme"]),
            ({"id": str(uuid4())}, ["id"]),
        ]
        for change, loc in cases:
            with self.subTest(change):
                response = self.command("patch", self.detail_url(place), change)
                self.assert_error(response, 400, "validation_error", loc)

    def test_put_is_not_offered(self):
        response = self.command("put", self.detail_url(self.create_place()), {})
        self.assert_error(response, 405, "validation_error")

    # Delete

    def test_delete_hides_the_place_and_keeps_the_row(self):
        place = self.create_place()
        response = self.command("delete", self.detail_url(place))
        self.assertEqual(response.status_code, 204, response.data)
        self.assertEqual(self.client.get(self.list_url).data["count"], 0)
        self.assert_error(
            self.client.get(self.detail_url(place)), 404, "object_not_found"
        )
        self.assertTrue(Place.all_objects.get().deleted)

    def test_delete_clears_the_place_of_its_missions_in_the_same_event(self):
        place, other_place = self.create_place(), self.create_place()
        missions = [self.create_mission(place=place) for _ in range(2)]
        elsewhere = self.create_mission(place=other_place)
        self.command("delete", self.detail_url(place))

        for mission in missions:
            old_date = mission.modified_date
            mission.refresh_from_db()
            self.assertIsNone(mission.place)
            self.assertGreater(mission.modified_date, old_date)
        elsewhere.refresh_from_db()
        self.assertEqual(elsewhere.place, other_place)
        event = Event.objects.get()
        self.assertEqual(event.before["place"]["id"], str(place.external_id))
        self.assertEqual(
            event.before["missions"],
            [
                {"id": str(mission.external_id), "place": str(place.external_id)}
                for mission in missions
            ],
        )

    # Access

    def test_another_user_cannot_see_or_change_it(self):
        place = self.create_place()
        self.client.force_authenticate(self.create_user(username="someone"))
        url = self.detail_url(place)
        self.assertEqual(self.client.get(self.list_url).data["count"], 0)
        for response in (
            self.client.get(url),
            self.command("patch", url, {"name": "Mine now"}),
            self.command("delete", url),
        ):
            self.assert_error(response, 404, "object_not_found")
        place.refresh_from_db()
        self.assertEqual(place.name, "Harbour ferry jetty")
        self.assertFalse(place.deleted)

    def test_signed_out(self):
        self.sign_out()
        url = self.detail_url(self.create_place())
        for response in (
            self.client.get(self.list_url),
            self.client.get(url),
            self.command("post", self.list_url, self.payload),
            self.command("patch", url, {"name": "Mine now"}),
            self.command("delete", url),
        ):
            self.assert_error(response, 401, "not_authenticated")
