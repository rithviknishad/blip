/** What the worker does with the messages that it gets, so that a test can do it too. */
import { networkOf, type By } from "@/map/route/network";
import { findPath } from "@/map/route/search";
import { streetsOf, type Streets } from "@/map/route/streets";
import {
  latitudeOf,
  longitudeOf,
  toUnits,
  unitsPerMetre,
} from "@/map/route/units";
import type { Coordinates } from "@/types/place/place";

/** A tile for the network. Or the question, after all the tiles. */
export type Message =
  | { x: number; y: number; tile: ArrayBuffer }
  | { from: Coordinates; to: Coordinates; by: By };
/** Longitude, latitude, longitude, latitude, ... Null when there is no way. */
export type Answer = Float64Array<ArrayBuffer> | null;

/** Takes messages, and gives an answer to each question. */
export function searcher() {
  const tiles: Streets[] = [];
  return (message: Message): Answer | undefined => {
    if ("tile" in message) {
      // Of a tile only the streets are kept.
      tiles.push(streetsOf(message.tile, message.x, message.y));
      return undefined;
    }
    const { from, to, by } = message;
    const path = findPath(networkOf(tiles, by), toUnits(from), toUnits(to), {
      by,
      unitsPerMetre: unitsPerMetre(to),
    });
    return (
      path &&
      Float64Array.from(
        path.flatMap(([x, y]) => [longitudeOf(x), latitudeOf(y)]),
      )
    );
  };
}
