/** What an area is called: the biggest town in it that the map knows. */
import { cellRect, GRID_ZOOM } from "@/map/areas";
import { readTile } from "@/map/vectorTile";
import type { Cell } from "@/types/area/area";
import { queryOptions } from "@tanstack/react-query";

export interface City {
  name: string;
  cell: Cell;
  /** How big it is, from 0 to 18. */
  rank: number;
}

const text = new TextDecoder();

/** A value of a tile: a text, or a whole number that is not below zero. */
function valueOf(bytes: Uint8Array) {
  // The field, then a number of 7 bits in each byte, the smallest first.
  let at = 1;
  let number = 0;
  for (let worth = 1; at < bytes.length; worth *= 128) {
    const byte = bytes[at++]!;
    number += (byte & 127) * worth;
    if (byte < 128) break;
  }
  const TEXT = 1;
  return bytes[0]! >> 3 === TEXT ? text.decode(bytes.subarray(at)) : number;
}

/** The towns in a tile of the map. */
export function citiesIn(
  data: ArrayBuffer,
  [z, x, y]: readonly [z: number, x: number, y: number],
): City[] {
  const layer = readTile(data).find(
    ({ name }) => text.decode(name) === "places",
  );
  if (!layer) return [];
  const { keys, values, extent, features } = layer;
  const words = keys.map((key) => text.decode(key));
  const size = 2 ** (GRID_ZOOM - z);
  return features.flatMap(({ tags, parts: [spot] }) => {
    const is: Record<string, string | number> = {};
    for (let i = 0; i < tags.length; i += 2)
      is[words[tags[i]!]!] = valueOf(values[tags[i + 1]!]!);
    const name = is["name:en"] ?? is.name;
    if (is.kind !== "locality" || !name || !spot) return [];
    const column = Math.floor((x + spot[0]! / extent) * size);
    const row = Math.floor((y + spot[1]! / extent) * size);
    return {
      name: String(name),
      cell: `${GRID_ZOOM}/${column}/${row}` as const,
      rank: Number(is.population_rank ?? 0),
    };
  });
}

/** The biggest one in the first of these cells that has any. */
export function cityOf(cities: readonly City[], cells: readonly Cell[]) {
  for (const cell of cells) {
    const [biggest] = cities
      .filter((city) => city.cell === cell)
      .sort((a, b) => b.rank - a.rank);
    if (biggest) return biggest.name;
  }
  return "";
}

/** The last zoom of the world, whose map has the big cities. */
const WORLD_ZOOM = 5;

/**
 * The big cities around a cell, from the map of the world, which is always here.
 * They stand in one tile, so moving around asks for nothing new. No request goes
 * anywhere but to the map file.
 */
export function worldCities(cell: Cell) {
  const [left, top] = cellRect(cell);
  const by = GRID_ZOOM - WORLD_ZOOM;
  const at = [WORLD_ZOOM, left >> by, top >> by] as const;
  return queryOptions({
    queryKey: ["cities", ...at],
    queryFn: async () => {
      const { worldTile } = await import("@/map/tiles");
      return citiesIn(await worldTile(...at), at);
    },
    staleTime: Infinity,
  });
}

/** The name of an area that is unlocked, from its own streets. May be empty. */
export async function nameFromDetail(cell: Cell) {
  const [left, top] = cellRect(cell);
  const at = [GRID_ZOOM, left, top] as const;
  const { detailTile } = await import("@/map/tiles");
  return cityOf(citiesIn(await detailTile(...at), at), [cell]);
}
