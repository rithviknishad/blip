"""
The fixed zoom 10 grid that areas are named after (ADR 0025). Everything that has to know
what a cell is, asks here.
"""

import math
import re

ZOOM = 10
SIZE = 2**ZOOM  # cells from west to east, and from north to south
PATTERN = r"^10/(0|[1-9][0-9]{0,3})/(0|[1-9][0-9]{0,3})$"
# About 10 m. A box that ends exactly on an edge also touches the cells next to it.
HAIR = 0.0001


def split_cell(cell):
    """The x and y of a cell. It has only one spelling, because it is also a name."""
    match = re.fullmatch(PATTERN, cell)
    if match:
        x, y = int(match[1]), int(match[2])
        if x < SIZE and y < SIZE:
            return x, y
    raise ValueError("Use a cell of the zoom 10 grid, such as 10/518/352.")


def check_cell(cell):
    split_cell(cell)
    return cell


def box(cell):
    """West, south, east and north in degrees, a hair inside the cell."""
    x, y = split_cell(cell)
    return (
        x / SIZE * 360 - 180 + HAIR,
        _latitude(y + 1) + HAIR,
        (x + 1) / SIZE * 360 - 180 - HAIR,
        _latitude(y) - HAIR,
    )


def _latitude(y):
    """The northern edge of row `y`, in the projection that web maps use."""
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / SIZE))))
