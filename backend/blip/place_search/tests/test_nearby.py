"""Nice places nearby. No test reaches the network, and every place is invented."""

import logging
from unittest.mock import call, patch

import requests
from django.core.cache import cache
from django.test import override_settings
from django.urls import reverse

from blip.place_search.providers.osm import PHOTON_KEY, wait_for_turn
from blip.place_search.tests.test_place_search import (
    HEADERS,
    SearchTestBase,
    answer,
    photon_feature,
)
from blip.utils.logging import WithoutQueryString

REVERSE = "https://photon.komoot.io/reverse"
NEAR = "9.98,76.28"
SIGHTS = [
    "leisure:park",
    "leisure:garden",
    "tourism:viewpoint",
    "tourism:museum",
    "tourism:gallery",
    "amenity:marketplace",
]


def places(*rows):
    """Each row is a name and a tag, as Photon sends them: the closest first."""
    return answer(
        {
            "features": [
                photon_feature(
                    name=name,
                    osm_id=number,
                    key=tag.split(":")[0],
                    value=tag.split(":")[1],
                )
                for number, (name, tag) in enumerate(rows, start=1)
            ]
        }
    )


class NearbyTestBase(SearchTestBase):
    def setUp(self):
        super().setUp()
        self.url = reverse("place-nearby")
        # The second of waiting is over.
        self.sleep.side_effect = lambda _: cache.delete(PHOTON_KEY)

    def nearby(self, near=NEAR, **params):
        return self.client.get(self.url, {"near": near, **params})

    def names(self, response):
        self.assertEqual(response.status_code, 200, response.data)
        return [place["name"] for place in response.data["results"]]


@override_settings(BLIP_SEARCH_PROVIDER="osm")
class NearbyTest(NearbyTestBase):
    def test_a_mix_of_kinds_with_the_closest_first(self):
        self.serve(
            places(
                ("First park", "leisure:park"),
                ("Second park", "leisure:garden"),
                ("Third park", "leisure:park"),
                ("Museum of Knots", "tourism:museum"),
                ("Breakwater", "tourism:viewpoint"),
            ),
            places(("Paper Boat", "amenity:cafe"), ("Second cup", "amenity:cafe")),
        )
        self.assertEqual(
            self.names(self.nearby()),
            [
                "First park",
                "Breakwater",
                "Paper Boat",
                "Museum of Knots",
                "Second park",
                "Second cup",
                "Third park",
            ],
        )

    def test_results_have_the_shape_of_a_search(self):
        self.serve(places(("Old market", "amenity:marketplace")))
        response = self.nearby(kind="market")
        self.assertEqual(
            response.data["results"],
            [
                {
                    "name": "Old market",
                    "address": "",
                    "latitude": 9.95835,
                    "longitude": 76.25918,
                    "category": "shop",
                    "osm_id": "node/1",
                }
            ],
        )

    def test_only_the_rounded_point_and_the_kinds_are_sent(self):
        self.serve(places(), places())
        self.nearby()
        shared = {
            "lat": 9.98,
            "lon": 76.28,
            "radius": 2.5,
            "limit": 50,
            "lang": "en",
        }
        self.assertEqual(
            self.get.call_args_list,
            [
                call(
                    REVERSE,
                    params={**shared, "osm_tag": tags},
                    headers=HEADERS,
                    timeout=5,
                )
                for tags in (SIGHTS, ["amenity:cafe"])
            ],
        )

    def test_one_kind_is_one_request(self):
        self.serve(places(("First park", "leisure:park")))
        self.assertEqual(self.names(self.nearby(kind="park")), ["First park"])
        self.assertEqual(
            self.get.call_args.kwargs["params"]["osm_tag"],
            ["leisure:park", "leisure:garden"],
        )

    def test_no_name_no_place_and_a_twin_is_left_out(self):
        self.serve(
            places(
                ("", "leisure:park"),
                ("Tamarind Park", "leisure:park"),
                ("TAMARIND PARK", "leisure:garden"),
                ("Not asked for", "amenity:fuel"),
            )
        )
        self.assertEqual(self.names(self.nearby(kind="park")), ["Tamarind Park"])

    def test_at_most_twenty(self):
        self.serve(places(*((f"Park {n}", "leisure:park") for n in range(30))))
        self.assertEqual(len(self.names(self.nearby(kind="park"))), 20)

    # The rules of the server

    def test_one_request_a_second_over_all_processes(self):
        self.serve(places(), places())
        self.nearby()
        # The first one goes at once, and the second one waits for its turn.
        self.assertEqual(self.sleep.call_count, 1)

    def test_waits_until_the_turn_of_another_process_is_over(self):
        cache.add(PHOTON_KEY, 1, timeout=60)
        waits = iter([False, False, False, True])

        def wait(_):
            if next(waits):
                cache.delete(PHOTON_KEY)

        self.sleep.side_effect = wait
        wait_for_turn(PHOTON_KEY)
        self.assertEqual(self.sleep.call_args_list, [call(0.2)] * 4)
        self.assertFalse(cache.add(PHOTON_KEY, 1, timeout=1))

    def test_gives_up_when_its_turn_never_comes(self):
        cache.add(PHOTON_KEY, 1, timeout=60)
        self.sleep.side_effect = None
        response = self.nearby(kind="park")
        self.assert_error(response, 503, "provider_unavailable")
        self.get.assert_not_called()

    def test_kept_for_a_week_also_when_nothing_is_there(self):
        self.serve(places(), places())
        with patch("blip.place_search.views.cache.set", wraps=cache.set) as keep:
            for _ in range(3):
                self.assertEqual(self.names(self.nearby()), [])
        self.assertEqual(self.get.call_count, 2)
        self.assertEqual(keep.call_args.kwargs["timeout"], 7 * 24 * 60 * 60)
        # Nor does the key say where.
        self.assertRegex(keep.call_args.args[0], r"^place-search:[0-9a-f]{64}$")

    def test_half_an_answer_is_used_and_not_kept(self):
        self.serve(requests.Timeout("slow"), places(("Paper Boat", "amenity:cafe")))
        self.assertEqual(self.names(self.nearby()), ["Paper Boat"])
        cache.delete(PHOTON_KEY)
        self.serve(places(("First park", "leisure:park")), places())
        self.assertEqual(self.names(self.nearby()), ["First park"])

    def test_no_answer_gives_503(self):
        self.serve(requests.Timeout("slow"), answer(status=429))
        self.assert_error(self.nearby(), 503, "provider_unavailable")

    # What is private

    def test_more_than_two_decimals_are_refused(self):
        for near in ("9.977,76.28", "9.98,76.281", "91,0", "0,181", "9.98", "a,b", ""):
            with self.subTest(near):
                self.assert_error(
                    self.nearby(near), 400, "validation_error", loc=["near"]
                )
        self.assert_error(
            self.client.get(self.url), 400, "validation_error", loc=["near"]
        )

    def test_an_unknown_kind_is_refused(self):
        response = self.nearby(kind="casino")
        self.assert_error(response, 400, "validation_error", loc=["kind"])

    def test_no_log_holds_the_point(self):
        self.serve(requests.Timeout("slow"), places(("Paper Boat", "amenity:cafe")))
        with self.assertNoLogs():
            self.nearby()
        self.serve(places(), places())
        cache.delete(PHOTON_KEY)
        with self.assertNoLogs():
            self.nearby()

    def test_a_refused_point_is_not_logged_either(self):
        with self.assertLogs("django.request", "WARNING") as logs:
            self.nearby("9.97712,76.28181")
        self.assertNotIn("9.97", "\n".join(logs.output))

    def test_the_line_of_the_server_ends_before_the_point(self):
        line = "GET /api/v1/place/nearby/?near=9.98,76.28 HTTP/1.1"
        record = logging.LogRecord("x", 20, "", 0, '"%s" %s', (line, "200"), None)
        WithoutQueryString().filter(record)
        self.assertEqual(
            record.getMessage(), '"GET /api/v1/place/nearby/ HTTP/1.1" 200'
        )

    def test_signed_out_gives_401(self):
        self.sign_out()
        self.assertEqual(self.nearby().status_code, 401)
        self.get.assert_not_called()


class FakeNearbyTest(NearbyTestBase):
    def test_the_stand_in_answers_without_a_network(self):
        self.assertEqual(len(self.names(self.nearby())), 5)
        self.assertEqual(
            self.names(self.nearby("48.86,2.35", kind="park")), ["Tamarind Park"]
        )
        place = self.nearby("48.86,2.35", kind="park").data["results"][0]
        self.assertAlmostEqual(place["latitude"], 48.8631)
        self.get.assert_not_called()
