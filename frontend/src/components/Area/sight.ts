/** What the user is looking at, and what the pill says about it. */
import type { MapInsets } from "@/atoms/map";
import { cellAt, rectOf, type Rect } from "@/map/areas";
import type { AreaError, AreaRead, Cell } from "@/types/area/area";
import type { Coordinates } from "@/types/place/place";
import type { Map as MapLibreMap } from "maplibre-gl";

export interface Sight {
  zoom: number;
  middle: Coordinates;
  /** Spots on the ground, spread evenly over the free part of the screen. */
  spots: readonly Coordinates[];
}

const COLUMNS = 8;
const ROWS = 12;
/** Looking up more than this from straight down, there is haze and then sky. */
const HAZE = 82;

export function sightOf(map: MapLibreMap, insets: MapInsets): Sight {
  const { clientWidth, clientHeight } = map.getContainer();
  const width = clientWidth - insets.left;
  const height = clientHeight - insets.bottom;
  const degrees = 180 / Math.PI;
  const half = Math.tan(map.getVerticalFieldOfView() / 2 / degrees);
  const at = (point: {
    lng: number;
    lat: number;
    wrap: () => typeof point;
  }) => {
    const { lng: longitude, lat: latitude } = point.wrap();
    return { longitude, latitude };
  };
  const spots: Coordinates[] = [];
  for (let row = 0; row < ROWS; row++) {
    const y = ((row + 0.5) / ROWS) * height;
    const above = Math.atan((1 - (2 * y) / clientHeight) * half) * degrees;
    if (map.getPitch() + above > HAZE) continue;
    for (let column = 0; column < COLUMNS; column++) {
      const x = insets.left + ((column + 0.5) / COLUMNS) * width;
      spots.push(at(map.unproject([x, y])));
    }
  }
  return { zoom: map.getZoom(), middle: at(map.getCenter()), spots };
}

/** Farther out, a screen holds more ground than anyone wants at once. */
const CLOSE_ENOUGH = 9;
/** A cell counts when it fills this share of the screen. */
const BIG = 1 / 4;
const MOST_CELLS = 4;

export type Say =
  | { kind: "offer" | "waiting"; cells: Cell[] }
  | { kind: "failed"; cells: Cell[]; error: AreaError };

/**
 * What there is to say about the ground in view: that it can be unlocked, that
 * it is on its way, or that it failed. Null when there is nothing to say.
 */
export function sayAbout(
  { zoom, middle, spots }: Sight,
  areas: readonly AreaRead[],
  /** The ground of the one map file of an older installation. */
  city: Rect | null,
): Say | null {
  if (zoom < CLOSE_ENOUGH) return null;
  const known = new Map(areas.map((area) => [area.cell, area]));
  const isOpen = (at: Coordinates) => {
    if (known.get(cellAt(at))?.state === "ready") return true;
    const { longitude: east, latitude: north } = at;
    const [x, y] = rectOf({ west: east, east, south: north, north });
    return !!city && x >= city[0] && y >= city[1] && x < city[2] && y < city[3];
  };

  const locked = spots.filter((at) => !isOpen(at));
  const count = new Map<Cell, number>();
  for (const at of locked) {
    const cell = cellAt(at);
    count.set(cell, (count.get(cell) ?? 0) + 1);
  }
  const big = [...count.keys()]
    .filter((cell) => count.get(cell)! > spots.length * BIG)
    .sort((a, b) => count.get(b)! - count.get(a)!);
  const cells = [
    ...new Set([...(isOpen(middle) ? [] : [cellAt(middle)]), ...big]),
  ].slice(0, MOST_CELLS);

  const here = cells.flatMap((cell) => known.get(cell) ?? []);
  if (here.some(({ state }) => state === "waiting" || state === "cutting"))
    return { kind: "waiting", cells };
  const failed = here.find(({ state }) => state === "failed");
  if (failed)
    return {
      kind: "failed",
      cells,
      error: failed.error ?? "source_unavailable",
    };
  return cells.length && locked.length > spots.length / 2
    ? { kind: "offer", cells }
    : null;
}
