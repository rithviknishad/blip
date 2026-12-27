import { metresBetween } from "@/lib/geo";
import type { LngLat } from "@/map/route/findWay";
import type { Coordinates } from "@/types/place/place";

/** A line on the map that somebody moves along. */
export interface Line {
  points: readonly LngLat[];
  /** How far each point is from the first one, along the line. Metres. */
  along: readonly number[];
}

/** Where on a line somebody is, or the nearest spot to them. */
export interface On {
  at: LngLat;
  /** Metres from its first point. */
  along: number;
  /** Metres from there to the user. */
  away: number;
}

const METRES_PER_DEGREE = 111_195;

export const spot = ([longitude, latitude]: LngLat): Coordinates => ({
  longitude,
  latitude,
});
export const lngLat = ({ longitude, latitude }: Coordinates): LngLat => [
  longitude,
  latitude,
];

export function lineOf(points: readonly LngLat[]): Line {
  const along = [0];
  for (let i = 1; i < points.length; i++)
    along.push(
      along[i - 1]! + metresBetween(spot(points[i - 1]!), spot(points[i]!)),
    );
  return { points, along };
}

export const lengthOf = ({ along }: Line) => along.at(-1)!;

/**
 * A line can pass the same corner twice. So a spot that is this many metres farther
 * along, or back, has to be a metre closer to be the one that is meant.
 */
const JUMP = 20;

/** The spot on a line that somebody is at, who was at `before` a moment ago. */
export function placeOn(line: Line, user: Coordinates, before = 0): On {
  const { points, along } = line;
  // Flat around the user, which is exact enough for the way through a city.
  const north = METRES_PER_DEGREE;
  const east = north * Math.cos((user.latitude * Math.PI) / 180);
  const flat = ([longitude, latitude]: LngLat) =>
    [
      (longitude - user.longitude) * east,
      (latitude - user.latitude) * north,
    ] as const;
  let best: On = { at: points[0]!, along: 0, away: Infinity };
  let least = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [from, to] = [points[i - 1]!, points[i]!];
    const [ax, ay] = flat(from);
    const [bx, by] = flat(to);
    const [dx, dy] = [bx - ax, by - ay];
    const square = dx * dx + dy * dy || 1;
    const share = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / square));
    const away = Math.hypot(ax + share * dx, ay + share * dy);
    const there = along[i - 1]! + share * (along[i]! - along[i - 1]!);
    const doubt = away + Math.abs(there - before) / JUMP;
    if (doubt >= least) continue;
    least = doubt;
    best = { at: between(from, to, share), along: there, away };
  }
  return best;
}

const between = (from: LngLat, to: LngLat, share: number): LngLat => [
  from[0] + share * (to[0] - from[0]),
  from[1] + share * (to[1] - from[1]),
];

/** The spot so many metres from the start of a line. */
export function spotAt({ points, along }: Line, metres: number): LngLat {
  const i = Math.max(
    1,
    along.findIndex((there) => there >= metres),
  );
  const step = along[i]! - along[i - 1]!;
  return between(
    points[i - 1]!,
    points[i]!,
    step ? (metres - along[i - 1]!) / step : 0,
  );
}

/** What is left of a line from a spot on it. */
export function restOf({ points, along }: Line, on: On): LngLat[] {
  const ahead = points.filter((_, i) => along[i]! > on.along);
  return [on.at, ...(ahead.length ? ahead : [points.at(-1)!])];
}
