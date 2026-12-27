/** An invented street network in the middle of an ocean, as tiles of a map file. */
import { TILE, type Spot } from "@/map/route/units";
import { cutTile, type Feature, type Layer } from "@/map/vectorTile";

/** The tile whose upper left corner is 0, 0 in these tests. */
export const ORIGIN = { x: 10_000, y: 16_383 };
/** On the equator, where it all lies. */
export const UNITS_PER_METRE = (2 ** 15 * TILE) / 40_075_016.7;

/** Metres east and south of the corner, as a spot on the map. */
export const at = (east: number, south: number): Spot => [
  ORIGIN.x * TILE + Math.round(east * UNITS_PER_METRE),
  ORIGIN.y * TILE + Math.round(south * UNITS_PER_METRE),
];
/** And back, in whole metres. */
export const metresOf = ([x, y]: Spot) => [
  Math.round((x - ORIGIN.x * TILE) / UNITS_PER_METRE),
  Math.round((y - ORIGIN.y * TILE) / UNITS_PER_METRE),
];

export interface Street {
  /** Its points, in metres east and south of the corner. */
  line: [east: number, south: number][];
  /** As in the map file. Without a kind, it is a minor road. */
  about?: Record<string, string | boolean>;
}

const bytes = (text: string) => new TextEncoder().encode(text);
const valueOf = (value: string | boolean) =>
  typeof value === "string"
    ? new Uint8Array([10, value.length, ...bytes(value)])
    : new Uint8Array([56, Number(value)]);

/** The tile so many tiles east and south of the first one, with these streets. */
export function tileWith(streets: readonly Street[], east = 0, south = 0) {
  const layer: Layer = {
    name: bytes("roads"),
    version: 2,
    extent: TILE,
    keys: [],
    values: [],
    features: [],
  };
  for (const { line, about } of streets) {
    const tags = Object.entries({ kind: "minor_road", ...about }).flatMap(
      ([key, value]) => [
        layer.keys.push(bytes(key)) - 1,
        layer.values.push(valueOf(value)) - 1,
      ],
    );
    const part = line.flatMap(([x, y]) => [
      Math.round(x * UNITS_PER_METRE) - east * TILE,
      Math.round(y * UNITS_PER_METRE) - south * TILE,
    ]);
    const [xs, ys] = [0, 1].map((axis) =>
      part.filter((_, i) => i % 2 === axis),
    ) as [number[], number[]];
    const box: Feature["box"] = [
      Math.min(...xs),
      Math.min(...ys),
      Math.max(...xs),
      Math.max(...ys),
    ];
    layer.features.push({ tags, type: 2, parts: [part], boxes: [box], box });
  }
  // Cut as a map file is: a little beyond the edge.
  return cutTile([layer], {});
}
