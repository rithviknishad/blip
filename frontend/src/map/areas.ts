import type { Cell } from "@/types/area/area";
import type { Coordinates } from "@/types/place/place";

/** An area is one tile of this zoom (ADR 0025). */
export const GRID_ZOOM = 10;
/** So many cells lie side by side around the Earth, and from top to bottom. */
export const GRID = 2 ** GRID_ZOOM;

export interface Bounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/**
 * Ground on the grid: left, top, right, bottom, counted in cells from the
 * north-west corner of the map. One cell is `[x, y, x + 1, y + 1]`.
 */
export type Rect = readonly [
  left: number,
  top: number,
  right: number,
  bottom: number,
];

/** From degrees to cells of the grid, and back. */
export const xOf = (longitude: number) => ((longitude + 180) / 360) * GRID;
export const yOf = (latitude: number) =>
  ((1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) / 2) * GRID;
export const longitudeOf = (x: number) => (x / GRID) * 360 - 180;
export const latitudeOf = (y: number) =>
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / GRID))) * 180) / Math.PI;

const around = (x: number) => ((x % GRID) + GRID) % GRID;
/** The map ends at 85 degrees, and so does the grid. */
const inside = (y: number) => Math.min(GRID - 1, Math.max(0, y));
const cellOf = (x: number, y: number): Cell => `${GRID_ZOOM}/${around(x)}/${y}`;

/** The cell that a spot lies in. */
export const cellAt = ({ latitude, longitude }: Coordinates) =>
  cellOf(Math.floor(xOf(longitude)), inside(Math.floor(yOf(latitude))));

export function cellRect(cell: Cell): Rect {
  const [, x = 0, y = 0] = cell.split("/").map(Number);
  return [x, y, x + 1, y + 1];
}

export const rectOf = ({ west, south, east, north }: Bounds): Rect => [
  xOf(west),
  yOf(north),
  xOf(east),
  yOf(south),
];

export function cellBounds(cell: Cell): Bounds {
  const [left, top, right, bottom] = cellRect(cell);
  return {
    west: longitudeOf(left),
    south: latitudeOf(bottom),
    east: longitudeOf(right),
    north: latitudeOf(top),
  };
}

/** Bounds that end at the edge of a cell do not reach into the next one. */
const HAIR = 1e-6;

/**
 * Every cell that lies in the bounds, or partly. West may be greater than east:
 * then they reach over the date line. At zoom 9 a screen has a handful of cells,
 * and at zoom 2 all million of them, so ask only when the map is close.
 */
export function cellsIn(bounds: Bounds): Cell[] {
  const [left, top, right, bottom] = rectOf(bounds);
  const first = Math.floor(left + HAIR);
  const past = Math.ceil((right < left ? right + GRID : right) - HAIR);
  const upper = inside(Math.floor(top + HAIR));
  const lower = inside(Math.ceil(bottom - HAIR) - 1);
  const cells: Cell[] = [];
  for (let y = upper; y <= lower; y++)
    for (let x = first; x < Math.min(past, first + GRID); x++)
      cells.push(cellOf(x, y));
  return cells;
}

const EQUATOR_M = 40_075_017;
/** The cell itself first, so that it also comes before one that is as near. */
const HERE_AND_BESIDE = [0, -1, 1];

/** The cell of a spot, and those around it that begin within `metres`, the nearest first. */
export function cellsWithin(spot: Coordinates, metres: number): Cell[] {
  const x = xOf(spot.longitude);
  const y = Math.min(GRID, Math.max(0, yOf(spot.latitude)));
  const [column, row] = [Math.floor(x), inside(Math.floor(y))];
  const size = (EQUATOR_M / GRID) * Math.cos((spot.latitude * Math.PI) / 180);
  const near: { cell: Cell; away: number }[] = [];
  for (const dy of HERE_AND_BESIDE)
    for (const dx of HERE_AND_BESIDE) {
      const [left, top] = [column + dx, row + dy];
      if (inside(top) !== top) continue;
      const east = Math.max(left - x, 0, x - left - 1);
      const south = Math.max(top - y, 0, y - top - 1);
      const away = Math.hypot(east, south) * size;
      if (away <= metres) near.push({ cell: cellOf(left, top), away });
    }
  return near.sort((a, b) => a.away - b.away).map(({ cell }) => cell);
}

/** The eight cells around one, and fewer at the top and the bottom of the map. */
export function neighbours(cell: Cell): Cell[] {
  const [x, y] = cellRect(cell);
  const cells: Cell[] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++)
      if ((dx || dy) && inside(y + dy) === y + dy)
        cells.push(cellOf(x + dx, y + dy));
  return cells;
}
