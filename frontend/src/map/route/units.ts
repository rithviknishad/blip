import type { Coordinates } from "@/types/place/place";

/** The zoom of the tiles that a way is looked for in. They have every street. */
export const STREET_ZOOM = 15;
/** So many units lie along the side of a tile. One is about 30 cm or less. */
export const TILE = 4096;

const WORLD = 2 ** STREET_ZOOM * TILE;
const EQUATOR_M = 40_075_016.7;

/** East and south from the corner of the map, in units. */
export type Spot = readonly [x: number, y: number];

export const toUnits = ({ latitude, longitude }: Coordinates): Spot => [
  ((longitude + 180) / 360) * WORLD,
  ((1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) / 2) *
    WORLD,
];

export const longitudeOf = (x: number) => (x / WORLD) * 360 - 180;
export const latitudeOf = (y: number) =>
  (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / WORLD))) * 180) / Math.PI;

/** How many units a metre is, around there. */
export const unitsPerMetre = ({ latitude }: Coordinates) =>
  WORLD / (EQUATOR_M * Math.cos((latitude * Math.PI) / 180));
