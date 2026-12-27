/**
 * The ground where I was, as cells of the zoom 18 grid, 75 to 150 m wide. Pure.
 * Nothing in this folder sends or logs anything: it stays on this device
 * (ADR 0013), and `private.test.ts` watches over that.
 */
import {
  cellRect,
  GRID,
  GRID_ZOOM,
  latitudeOf,
  longitudeOf,
  xOf,
  yOf,
} from "@/map/areas";
import type { Cell } from "@/types/area/area";
import type { Coordinates } from "@/types/place/place";
import type { FeatureCollection, Polygon } from "geojson";

const CELL_ZOOM = 18;
/** An area of the zoom 10 grid has so many cells side by side. */
export const SIDE = 2 ** (CELL_ZOOM - GRID_ZOOM);
/** Ground this near to where I was counts as known. */
export const NEAR_M = 40;
/** As the map has it, whose Earth is a ball of this size. */
const EARTH_ROUND_M = 40_075_016.686;

/**
 * For each area with visited ground one byte for each cell, row by row from the
 * north-west: 255 where I was, else 0. A change makes a new map and a new list.
 */
export type Visited = ReadonlyMap<Cell, Uint8Array>;
/** One cell: its area, and its number in there. */
export type Spot = readonly [area: Cell, cell: number];
export const NOWHERE: Visited = new Map();

/** The width of a cell in metres. The map stretches the Earth to the north. */
const widthAt = (latitude: number) =>
  (EARTH_ROUND_M * Math.cos((latitude * Math.PI) / 180)) / (GRID * SIDE);

/** The cell in this column and row, counted from the corner of the world. */
function spotAt(column: number, row: number): Spot {
  const wide = GRID * SIDE;
  const x = ((column % wide) + wide) % wide; // over the date line
  const y = Math.min(wide - 1, Math.max(0, row));
  const area: Cell = `${GRID_ZOOM}/${Math.floor(x / SIDE)}/${Math.floor(y / SIDE)}`;
  return [area, (y % SIDE) * SIDE + (x % SIDE)];
}

/** The cell that a spot on Earth lies in. */
export const spotOf = ({ latitude, longitude }: Coordinates) =>
  spotAt(Math.floor(xOf(longitude) * SIDE), Math.floor(yOf(latitude) * SIDE));

/** Every cell that is at most `NEAR_M` away, the one I stand in among them. */
export function spotsNear({ latitude, longitude }: Coordinates): Spot[] {
  const [x, y] = [xOf(longitude) * SIDE, yOf(latitude) * SIDE];
  const near = NEAR_M / widthAt(latitude);
  const spots: Spot[] = [];
  for (let row = Math.floor(y - near); row <= y + near; row++)
    for (let column = Math.floor(x - near); column <= x + near; column++) {
      const east = Math.max(column - x, 0, x - column - 1);
      const south = Math.max(row - y, 0, y - row - 1);
      if (Math.hypot(east, south) <= near) spots.push(spotAt(column, row));
    }
  return spots;
}

const has = (visited: Visited, [area, cell]: Spot) =>
  visited.get(area)?.[cell] === 255;

/** Whether I was in the cell of this place. */
export const isVisited = (visited: Visited, place: Coordinates) =>
  has(visited, spotOf(place));

/** Adds cells. `added` are those that were not visited before. */
export function visit(visited: Visited, spots: Iterable<Spot>) {
  const added = [...spots].filter((spot) => !has(visited, spot));
  if (added.length === 0) return { visited, added };
  const next = new Map(visited);
  const copied = new Set<Cell>();
  for (const [area, cell] of added) {
    if (!copied.has(area)) {
      next.set(area, next.get(area)?.slice() ?? new Uint8Array(SIDE * SIDE));
      copied.add(area);
    }
    next.get(area)![cell] = 255;
  }
  return { visited: next as Visited, added };
}

/** The numbers of the visited cells of an area, as they are saved. */
export function packed(cells: Uint8Array) {
  const numbers: number[] = [];
  cells.forEach((value, cell) => value === 255 && numbers.push(cell));
  return Uint16Array.from(numbers);
}

export function unpacked(numbers: Uint16Array) {
  const cells = new Uint8Array(SIDE * SIDE);
  for (const number of numbers) cells[number] = 255;
  return cells;
}

/** The column and row of each visited cell, from the corner of the world. */
function* cellsOf(visited: Visited) {
  for (const [area, cells] of visited) {
    const [left, top] = cellRect(area);
    for (const cell of packed(cells)) {
      const [column, row] = [cell % SIDE, Math.floor(cell / SIDE)];
      yield [left * SIDE + column, top * SIDE + row] as const;
    }
  }
}

export function squareKilometres(visited: Visited) {
  let sum = 0;
  for (const [, row] of cellsOf(visited))
    sum += (widthAt(latitudeOf((row + 0.5) / SIDE)) / 1000) ** 2;
  return sum;
}

/** Six decimals are about 10 cm. */
const round = (degrees: number) => Number(degrees.toFixed(6));

/** For other map programs: one square for each cell. Its ID is that of a tile. */
export function geoJsonOf(visited: Visited): FeatureCollection<Polygon, null> {
  return {
    type: "FeatureCollection",
    features: Array.from(cellsOf(visited), ([column, row]) => {
      const [west, east] = [column, column + 1].map((x) =>
        round(longitudeOf(x / SIDE)),
      ) as [number, number];
      const [north, south] = [row, row + 1].map((y) =>
        round(latitudeOf(y / SIDE)),
      ) as [number, number];
      return {
        type: "Feature",
        id: `${CELL_ZOOM}/${column}/${row}`,
        properties: null,
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [west, south],
              [east, south],
              [east, north],
              [west, north],
              [west, south],
            ],
          ],
        },
      };
    }),
  };
}
