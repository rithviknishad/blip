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


@override_settings(BLIP_SEARCH_PROVIDER="osm")
class PlaceSearchTest(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.url = reverse("place-search-external")
        self.sleep = patch("blip.place_search.providers.osm.time.sleep").start()
        self.addCleanup(patch.stopall)

    def search(self, params):
        return self.client.get(self.url, params)

    def requests_made(self, get):
        return [call.args[0] for call in get.call_args_list]

    # Shape and parameters

    def test_results_have_the_contract_shape(self):
        with patch(
            "requests.get",
            return_value=answer(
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
            ),
        ):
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
        with patch(
            "requests.get", side_effect=[answer({"features": []}), answer([])]
        ) as get:
            self.search({"q": "  Spice  "})
        self.assertEqual(
            get.call_args_list[0],
            call(
                PHOTON,
                params={"q": "Spice", "limit": 8, "lang": "en"},
                headers=HEADERS,
                timeout=5,
            ),
        )

    def test_photon_with_near_sends_the_map_box(self):
        with patch(
            "requests.get", side_effect=[answer({"features": []}), answer([])]
        ) as get:
            self.search({"q": "spice", "near": "9.9,76.2"})
        self.assertEqual(
            get.call_args_list[0],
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
        with patch(
            "requests.get",
            side_effect=[answer({"features": []}), answer([nominatim_item()])],
        ) as get:
            self.search({"q": "spice", "near": "9.9,76.2"})
        self.assertEqual(get.call_args_list[1].args[0], NOMINATIM)
        self.assertEqual(
            get.call_args_list[1].kwargs,
            {
                "params": {
                    "q": "spice",
                    "format": "jsonv2",
                    "limit": 8,
                    "accept-language": "en",
                    "viewbox": "75.7,10.4,76.7,9.4",
                    "bounded": 1,
                },
                "headers": HEADERS,
                "timeout": 5,
            },
        )

    def test_nominatim_without_near_sends_no_box(self):
        with patch(
            "requests.get",
            side_effect=[answer({"features": []}), answer([])],
        ) as get:
            self.search({"q": "spice"})
        self.assertEqual(
            get.call_args_list[1].kwargs["params"],
            {"q": "spice", "format": "jsonv2", "limit": 8, "accept-language": "en"},
        )

    # Fallbacks

    def test_photon_empty_then_nominatim(self):
        with patch(
            "requests.get",
            side_effect=[answer({"features": []}), answer([nominatim_item()])],
        ) as get:
            response = self.search({"q": "spice"})
        self.assertEqual(len(response.data["results"]), 1)
        self.assertEqual(response.data["results"][0]["osm_id"], "node/1")
        self.assertEqual(get.call_count, 2)

    def test_photon_fails_then_nominatim(self):
        with patch(
            "requests.get",
            side_effect=[
                requests.ConnectionError("down"),
                answer([nominatim_item(osm_type="way", osm_id=7)]),
            ],
        ):
            response = self.search({"q": "spice"})
        self.assertEqual(response.data["results"][0]["osm_id"], "way/7")

    def test_photon_status_not_200_counts_as_a_failure(self):
        with patch(
            "requests.get",
            side_effect=[answer(status=500), answer([nominatim_item()])],
        ):
            response = self.search({"q": "spice"})
        self.assertEqual(len(response.data["results"]), 1)

    def test_photon_not_json_counts_as_a_failure(self):
        with patch(
            "requests.get",
            side_effect=[answer(not_json=True), answer([nominatim_item()])],
        ):
            response = self.search({"q": "spice"})
        self.assertEqual(len(response.data["results"]), 1)

    def test_both_fail_gives_provider_unavailable(self):
        with patch(
            "requests.get",
            side_effect=[requests.Timeout("slow"), requests.Timeout("slow")],
        ):
            response = self.search({"q": "spice"})
        self.assertEqual(response.status_code, 503, response.data)
        self.assertEqual(response.data["errors"][0]["type"], "provider_unavailable")

    def test_failures_are_not_cached(self):
        with patch(
            "requests.get",
            side_effect=[requests.Timeout("slow"), requests.Timeout("slow")],
        ):
            self.search({"q": "spice"})
        with patch(
            "requests.get",
            side_effect=[answer({"features": [photon_feature()]})],
        ) as get:
            response = self.search({"q": "spice"})
        self.assertEqual(len(response.data["results"]), 1)
        self.assertEqual(get.call_count, 1)

    def test_one_empty_one_failed_gives_an_empty_list(self):
        with patch(
            "requests.get",
            side_effect=[answer({"features": []}), requests.Timeout("slow")],
        ):
            response = self.search({"q": "spice"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, {"results": []})

    def test_photon_failed_and_nominatim_empty_gives_an_empty_list(self):
        with patch(
            "requests.get",
            side_effect=[requests.Timeout("slow"), answer([])],
        ):
            response = self.search({"q": "spice"})
        self.assertEqual(response.data, {"results": []})

    # Mapping

    def test_place_without_a_name_is_left_out(self):
        body = {
            "features": [
                photon_feature(name=""),
                photon_feature(name="Kept place", osm_id=2),
            ]
        }
        with patch("requests.get", return_value=answer(body)):
            response = self.search({"q": "place"})
        self.assertEqual(
            [place["name"] for place in response.data["results"]], ["Kept place"]
        )

    def test_nominatim_address_drops_the_first_part(self):
        with patch(
            "requests.get",
            side_effect=[answer({"features": []}), answer([nominatim_item()])],
        ):
            response = self.search({"q": "spice"})
        self.assertEqual(
            response.data["results"][0]["address"],
            "Harbour side, Old town, Sample city",
        )

    def test_photon_address_skips_empty_parts(self):
        with patch(
            "requests.get",
            return_value=answer({"features": [photon_feature(city="Sample city")]}),
        ):
            response = self.search({"q": "spice"})
        self.assertEqual(response.data["results"][0]["address"], "Sample city")

    def test_results_are_capped_at_eight(self):
        features = [
            photon_feature(name=f"Place {number}", osm_id=number)
            for number in range(10)
        ]
        with patch("requests.get", return_value=answer({"features": features})):
            response = self.search({"q": "place"})
        self.assertEqual(len(response.data["results"]), 8)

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

    # Cache and logs

    def test_second_equal_search_sends_no_request(self):
        with patch(
            "requests.get", return_value=answer({"features": [photon_feature()]})
        ) as get:
            self.search({"q": "Spice", "near": "9.9,76.2"})
            self.search({"q": "  SPICE ", "near": "9.9,76.2"})
        self.assertEqual(get.call_count, 1)

    def test_empty_answer_is_cached_too(self):
        with patch(
            "requests.get", side_effect=[answer({"features": []}), answer([])]
        ) as get:
            self.search({"q": "nothing"})
            self.search({"q": "nothing"})
        self.assertEqual(get.call_count, 2)

    def test_nominatim_waits_once_when_it_was_just_asked(self):
        with patch("requests.get", return_value=answer([])):
            self.search({"q": "first"})  # Photon is empty: Nominatim asked, no wait
            self.search({"q": "second"})
        self.sleep.assert_called_once_with(1)

    def test_a_search_logs_nothing(self):
        with (
            patch(
                "requests.get", return_value=answer({"features": [photon_feature()]})
            ),
            self.assertNoLogs(),
        ):
            self.search({"q": "secret street"})

    def test_a_failed_search_logs_nothing(self):
        with (
            patch(
                "requests.get",
                side_effect=[requests.Timeout("slow"), requests.Timeout("slow")],
            ),
            self.assertNoLogs(),
        ):
            self.search({"q": "secret street"})

    # Validation and sign-in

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


class FakePlaceSearchTest(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        cache.clear()
        self.url = reverse("place-search-external")

    def test_fake_provider_returns_matching_places_ignoring_case(self):
        response = self.client.get(self.url, {"q": "LANTERN"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(
            [place["name"] for place in response.data["results"]],
            ["Lantern Noodle House", "Lantern Lending Library"],
        )
