from unittest.mock import MagicMock, call, patch

import requests
from django.core.cache import cache
from django.test import override_settings
from django.urls import reverse

from blip.place_search.providers.osm import category_of
from blip.utils.tests.base import BlipAPITestBase

PHOTON = "https://photon.komoot.io/api/"
NOMINATIM = "https://nominatim.openstreetmap.org/search"
HEADERS = {"User-Agent": "blip-map/1.0"}


def answer(body=None, *, status=200, not_json=False):
    response = MagicMock(status_code=status)
    if not_json:
        response.json.side_effect = requests.JSONDecodeError("nope", "", 0)
    else:
        response.json.return_value = body
    return response


def photon_feature(
    name="Spice market",
    osm_type="N",
    osm_id=1,
    key="amenity",
    value="restaurant",
    lon=76.25918,
    lat=9.95835,
    **properties,
):
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [lon, lat]},
        "properties": {
            "name": name,
            "osm_type": osm_type,
            "osm_id": osm_id,
            "osm_key": key,
            "osm_value": value,
            **properties,
        },
    }


def nominatim_item(
    name="Spice market",
    osm_type="node",
    osm_id=1,
    category="amenity",
    place_type="restaurant",
    lat="9.95835",
    lon="76.25918",
    display_name="Spice market, Harbour side, Old town, Sample city",
):
    return {
        "name": name,
        "display_name": display_name,
        "osm_type": osm_type,
        "osm_id": osm_id,
        "category": category,
        "type": place_type,
        "lat": lat,
        "lon": lon,
    }


class SearchTestBase(BlipAPITestBase):
    """No test can reach the network: `requests.get` fails the test unless a test serves answers."""

    def setUp(self):
        super().setUp()
        cache.clear()
        self.url = reverse("place-search-external")
        self.get = self.start_patch(
            "requests.get",
            side_effect=AssertionError("A test sent a real request."),
        )
        self.sleep = self.start_patch("blip.place_search.providers.osm.time.sleep")

    def start_patch(self, target, **kwargs):
        patcher = patch(target, **kwargs)
        self.addCleanup(patcher.stop)
        return patcher.start()

    def serve(self, *answers):
        """The next calls to `requests.get` get these answers, in order."""
        self.get.side_effect = list(answers)

    def search(self, params):
        return self.client.get(self.url, params)


@override_settings(BLIP_SEARCH_PROVIDER="osm")
class PlaceSearchTest(SearchTestBase):
    # Shape and parameters

    def test_results_have_the_contract_shape(self):
        self.serve(
            answer(
                {
                    "features": [
                        photon_feature(
                            street="Quay road",
                            housenumber="4",
                            district="Old town",
                            city="Sample city",
                        )
                    ]
                }
            )
        )
        response = self.search({"q": "spice"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data,
            {
                "results": [
                    {
                        "name": "Spice market",
                        "address": "4 Quay road, Old town, Sample city",
                        "latitude": 9.95835,
                        "longitude": 76.25918,
                        "category": "food",
                        "osm_id": "node/1",
                    }
                ]
            },
        )

    def test_photon_without_near_sends_only_the_query(self):
        self.serve(answer({"features": []}), answer([]))
        self.search({"q": "  Spice  "})
        self.assertEqual(
            self.get.call_args_list[0],
            call(
                PHOTON,
                params={"q": "Spice", "limit": 8, "lang": "en"},
                headers=HEADERS,
                timeout=5,
            ),
        )

    def test_photon_with_near_sends_the_map_box(self):
        self.serve(answer({"features": []}), answer([]))
        self.search({"q": "spice", "near": "9.9,76.2"})
        self.assertEqual(
            self.get.call_args_list[0],
            call(
                PHOTON,
                params={
                    "q": "spice",
                    "limit": 8,
                    "lang": "en",
                    "lat": 9.9,
                    "lon": 76.2,
                    "bbox": "75.7,9.4,76.7,10.4",
                },
                headers=HEADERS,
                timeout=5,
            ),
        )

    def test_nominatim_gets_the_bounded_view_box(self):
        self.serve(answer({"features": []}), answer([nominatim_item()]))
        self.search({"q": "spice", "near": "9.9,76.2"})
        self.assertEqual(
            self.get.call_args_list[1],
            call(
                NOMINATIM,
                params={
                    "q": "spice",
                    "format": "jsonv2",
                    "limit": 8,
                    "accept-language": "en",
                    "viewbox": "75.7,10.4,76.7,9.4",
                    "bounded": 1,
                },
                headers=HEADERS,
                timeout=5,
            ),
        )

    def test_nominatim_without_near_sends_no_box(self):
        self.serve(answer({"features": []}), answer([]))
        self.search({"q": "spice"})
        self.assertEqual(
            self.get.call_args_list[1].kwargs["params"],
            {"q": "spice", "format": "jsonv2", "limit": 8, "accept-language": "en"},
        )

    def test_box_stays_on_the_map_at_the_top_right(self):  # Point 4
        self.serve(answer({"features": []}), answer([]))
        self.search({"q": "spice", "near": "89.9,179.9"})
        self.assertEqual(
            self.get.call_args_list[0].kwargs["params"]["bbox"],
            "179.4,89.4,180.0,90.0",
        )
        self.assertEqual(
            self.get.call_args_list[1].kwargs["params"]["viewbox"],
            "179.4,90.0,180.0,89.4",
        )

    def test_box_stays_on_the_map_at_the_bottom_left(self):  # Point 4
        self.serve(answer({"features": []}), answer([]))
        self.search({"q": "spice", "near": "-89.9,-179.9"})
        self.assertEqual(
            self.get.call_args_list[0].kwargs["params"]["bbox"],
            "-180.0,-90.0,-179.4,-89.4",
        )

    # Fallbacks

    def test_photon_empty_then_nominatim(self):
        self.serve(answer({"features": []}), answer([nominatim_item()]))
        response = self.search({"q": "spice"})
        self.assertEqual(len(response.data["results"]), 1)
        self.assertEqual(response.data["results"][0]["osm_id"], "node/1")
        self.assertEqual(self.get.call_count, 2)

    def test_photon_fails_then_nominatim(self):
        self.serve(
            requests.ConnectionError("down"),
            answer([nominatim_item(osm_type="way", osm_id=7)]),
        )
        response = self.search({"q": "spice"})
        self.assertEqual(response.data["results"][0]["osm_id"], "way/7")

    def test_photon_status_not_200_counts_as_a_failure(self):
        self.serve(answer(status=500), answer([nominatim_item()]))
        response = self.search({"q": "spice"})
        self.assertEqual(len(response.data["results"]), 1)

    def test_photon_not_json_counts_as_a_failure(self):
        self.serve(answer(not_json=True), answer([nominatim_item()]))
        response = self.search({"q": "spice"})
        self.assertEqual(len(response.data["results"]), 1)

    def test_both_fail_gives_provider_unavailable(self):
        self.serve(requests.Timeout("slow"), requests.Timeout("slow"))
        response = self.search({"q": "spice"})
        self.assertEqual(response.status_code, 503, response.data)
        self.assertEqual(response.data["errors"][0]["type"], "provider_unavailable")

    def test_one_empty_one_failed_gives_an_empty_list(self):
        self.serve(answer({"features": []}), requests.Timeout("slow"))
        response = self.search({"q": "spice"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {"results": []})

    def test_photon_failed_and_nominatim_empty_gives_an_empty_list(self):
        self.serve(requests.Timeout("slow"), answer([]))
        response = self.search({"q": "spice"})
        self.assertEqual(response.data, {"results": []})

    # Point 1: one bad result never costs the good ones

    def test_bad_photon_results_are_left_out_and_good_ones_kept(self):  # Point 1
        bad = [
            {
                "type": "Feature",
                "geometry": None,
                "properties": {"name": "No geometry", "osm_type": "N", "osm_id": 5},
            },
            {
                "type": "Feature",
                "geometry": {"type": "Point"},
                "properties": {"name": "No coords", "osm_type": "N", "osm_id": 6},
            },
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [76.2, None]},
                "properties": {"name": "Null lat", "osm_type": "N", "osm_id": 9},
            },
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [76.2, 9.9]},
                "properties": None,
            },
            photon_feature(name=None, osm_id=7),
            photon_feature(
                name="Good one",
                osm_id=8,
                housenumber=None,
                street=None,
                district=None,
                city="Sample city",
            ),
        ]
        self.serve(answer({"features": bad}))
        response = self.search({"q": "place"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            response.data["results"],
            [
                {
                    "name": "Good one",
                    "address": "Sample city",
                    "latitude": 9.95835,
                    "longitude": 76.25918,
                    "category": "food",
                    "osm_id": "node/8",
                }
            ],
        )

    def test_bad_nominatim_items_are_left_out_and_good_ones_kept(self):  # Point 1
        without_lat = nominatim_item(name="No lat")
        del without_lat["lat"]
        self.serve(
            answer({"features": []}),
            answer(
                [
                    without_lat,
                    nominatim_item(name="Null display", display_name=None),
                    nominatim_item(name="Good nominatim", osm_id=3),
                ]
            ),
        )
        response = self.search({"q": "spice"})
        self.assertEqual(
            [(place["name"], place["address"]) for place in response.data["results"]],
            [
                ("Null display", ""),
                ("Good nominatim", "Harbour side, Old town, Sample city"),
            ],
        )

    def test_a_result_without_a_name_is_left_out(self):
        self.serve(
            answer(
                {
                    "features": [
                        photon_feature(name=""),
                        photon_feature(name="Kept place", osm_id=2),
                    ]
                }
            )
        )
        response = self.search({"q": "place"})
        self.assertEqual(
            [place["name"] for place in response.data["results"]], ["Kept place"]
        )

    def test_nominatim_address_drops_the_first_part(self):
        self.serve(answer({"features": []}), answer([nominatim_item()]))
        response = self.search({"q": "spice"})
        self.assertEqual(
            response.data["results"][0]["address"],
            "Harbour side, Old town, Sample city",
        )

    def test_photon_address_skips_empty_parts(self):
        self.serve(answer({"features": [photon_feature(city="Sample city")]}))
        response = self.search({"q": "spice"})
        self.assertEqual(response.data["results"][0]["address"], "Sample city")

    def test_results_are_capped_at_eight(self):
        features = [
            photon_feature(name=f"Place {number}", osm_id=number)
            for number in range(10)
        ]
        self.serve(answer({"features": features}))
        response = self.search({"q": "place"})
        self.assertEqual(len(response.data["results"]), 8)

    # Point 3: broken characters

    def test_broken_characters_are_removed(self):  # Point 3
        self.serve(
            answer(
                {
                    "features": [
                        photon_feature(
                            name="Spice\ud800 market",
                            city="Sample\udfff city",
                        )
                    ]
                }
            )
        )
        response = self.search({"q": "spice"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["results"][0]["name"], "Spice market")
        self.assertEqual(response.data["results"][0]["address"], "Sample city")

    def test_every_category_rule(self):
        cases = [
            ("amenity", "cafe", "food"),
            ("amenity", "pharmacy", "health"),
            ("amenity", "parking", "transport"),
            ("railway", "station", "transport"),
            ("shop", "bakery", "shop"),
            ("tourism", "museum", "culture"),
            ("amenity", "library", "culture"),
            ("historic", "ruins", "culture"),
            ("leisure", "park", "outdoors"),
            ("natural", "peak", "outdoors"),
            ("tourism", "viewpoint", "outdoors"),
            ("office", "company", "work"),
            ("amenity", "post_box", "service"),
            ("craft", "pottery", "other"),
        ]
        for key, value, expected in cases:
            with self.subTest(key=key, value=value):
                self.assertEqual(category_of(key, value), expected)

    # Point 2 and the cache

    def test_second_equal_search_sends_no_request(self):
        self.serve(answer({"features": [photon_feature()]}))
        self.search({"q": "Spice", "near": "9.9,76.2"})
        self.search({"q": "  SPICE ", "near": "9.9,76.2"})
        self.assertEqual(self.get.call_count, 1)

    def test_empty_answer_from_both_services_is_cached(self):
        self.serve(answer({"features": []}), answer([]))
        self.search({"q": "nothing"})
        self.search({"q": "nothing"})
        self.assertEqual(self.get.call_count, 2)

    def test_empty_answer_from_one_service_is_not_cached(self):  # Point 2
        self.serve(answer({"features": []}), requests.Timeout("slow"))
        self.assertEqual(self.search({"q": "nothing"}).data, {"results": []})
        self.serve(answer({"features": []}), requests.Timeout("slow"))
        self.assertEqual(self.search({"q": "nothing"}).data, {"results": []})
        self.assertEqual(self.get.call_count, 4)

    def test_results_from_one_service_are_cached(self):  # Point 2
        self.serve(requests.Timeout("slow"), answer([nominatim_item()]))
        self.search({"q": "spice"})
        self.search({"q": "spice"})
        self.assertEqual(self.get.call_count, 2)

    def test_failures_are_not_cached(self):
        self.serve(requests.Timeout("slow"), requests.Timeout("slow"))
        self.search({"q": "spice"})
        self.serve(answer({"features": [photon_feature()]}))
        response = self.search({"q": "spice"})
        self.assertEqual(len(response.data["results"]), 1)
        self.assertEqual(self.get.call_count, 3)

    def test_nominatim_waits_once_when_it_was_just_asked(self):
        self.serve(
            answer({"features": []}), answer([]), answer({"features": []}), answer([])
        )
        self.search({"q": "first"})
        self.search({"q": "second"})
        self.sleep.assert_called_once_with(1)

    def test_a_search_logs_nothing(self):
        self.serve(answer({"features": [photon_feature()]}))
        with self.assertNoLogs():
            self.search({"q": "secret street"})

    def test_a_failed_search_logs_nothing(self):
        self.serve(requests.Timeout("slow"), requests.Timeout("slow"))
        with self.assertNoLogs():
            self.search({"q": "secret street"})

    # Validation and sign-in: no request is sent, the guard stays in place

    def test_query_too_short_gives_400(self):
        response = self.search({"q": " a "})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["errors"][0]["loc"], ["q"])

    def test_near_with_two_decimals_gives_400(self):
        response = self.search({"q": "spice", "near": "9.95,76.2"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data["errors"][0]["loc"], ["near"])

    def test_near_out_of_range_gives_400(self):
        response = self.search({"q": "spice", "near": "91.0,76.2"})
        self.assertEqual(response.status_code, 400)

    def test_signed_out_gives_401(self):
        self.sign_out()
        response = self.search({"q": "spice"})
        self.assertEqual(response.status_code, 401)
        self.get.assert_not_called()


class FakePlaceSearchTest(SearchTestBase):
    def test_fake_provider_returns_matching_places_ignoring_case(self):
        response = self.search({"q": "LANTERN"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            [place["name"] for place in response.data["results"]],
            ["Lantern Noodle House", "Lantern Lending Library"],
        )
        self.get.assert_not_called()
