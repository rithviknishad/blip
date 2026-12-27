import math

from django.test import SimpleTestCase

from blip.area.cells import SIZE, box, cells_within, check_cell

DEEPEST = 15  # the last zoom that is cut
INSIDE = 2 ** (DEEPEST - 10)  # its tiles along one edge of a cell


def tile_at(longitude, latitude):
    """The tile of the deepest zoom at a point, worked out the usual way."""
    size = 2**DEEPEST
    angle = math.radians(latitude)
    x = (longitude + 180) / 360 * size
    y = (1 - math.asinh(math.tan(angle)) / math.pi) / 2 * size
    return math.floor(x), math.floor(y)


class CellTest(SimpleTestCase):
    def test_a_cell_has_one_spelling(self):
        for cell in ("10/0/0", "10/518/352", "10/1023/1023"):
            self.assertEqual(check_cell(cell), cell)
        for wrong in (
            "",
            "518/352",
            "9/518/352",
            "10/1024/0",
            "10/0/1024",
            "10/-1/0",
            "10/0518/352",
            "10/518/352/",
            "10/518/352\n",
            " 10/518/352",
            "10/५१८/352",
            "10/../352",
            "10/518.5/352",
        ):
            with self.subTest(wrong), self.assertRaises(ValueError):
                check_cell(wrong)

    def test_a_box_holds_every_tile_of_its_cell_and_no_other(self):
        for x, y in ((0, 0), (SIZE - 1, SIZE - 1), (518, 352), (728, 483), (512, 512)):
            with self.subTest(x=x, y=y):
                west, south, east, north = (
                    float(f"{degrees:.5f}") for degrees in box(f"10/{x}/{y}")
                )
                self.assertEqual(tile_at(west, north), (x * INSIDE, y * INSIDE))
                self.assertEqual(
                    tile_at(east, south),
                    ((x + 1) * INSIDE - 1, (y + 1) * INSIDE - 1),
                )

    def test_the_cells_around_a_spot(self):
        """The same cities are in frontend/src/map/areas.test.ts."""
        for name, spot, cells in (
            (
                "Lisbon",
                (38.7223, -9.1393),
                ["10/486/392", "10/485/392", "10/486/391", "10/485/391"],
            ),
            ("Madrid", (40.4168, -3.7038), ["10/501/386", "10/501/385"]),
            (
                "Paris",
                (48.8566, 2.3522),
                ["10/518/352", "10/518/351", "10/519/352", "10/519/351"],
            ),
            ("Rome", (41.8933, 12.4829), ["10/547/380"]),
        ):
            with self.subTest(name):
                self.assertEqual(cells_within(*spot, 12_000), cells)
        self.assertEqual(cells_within(0.1, -179.99, 5000), ["10/0/511", "10/1023/511"])
        for latitude, cell in ((90, "10/512/0"), (-90, "10/512/1023")):
            self.assertEqual(cells_within(latitude, 0.1, 0), [cell])
