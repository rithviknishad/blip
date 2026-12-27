/**
 * Works out from single positions which ground I am riding to. Pure: no clock, no
 * device, and nothing is kept outside `track`. It would rather say nothing than
 * guess, because each cell that it names is fetched by my server.
 */
import { bearingBetween, metresBetween } from "@/lib/geo";
import { FRESH_MS, type Fix } from "@/location/arrival";
import { cellAt } from "@/map/areas";
import type { Cell } from "@/types/area/area";
import type { Coordinates } from "@/types/place/place";

/** My last positions, the oldest first. */
export type Track = readonly Fix[];

/** Slower than this I walk, or stand. */
const SLOWEST_M_PER_S = 3;
/** Faster than this is a wrong position, or a plane. */
const FASTEST_M_PER_S = 100;
/** Next to a cell of 30 km, a rough position is good enough. */
const ROUGH_M = 100;
/** So much of the way behind me says where I am going, also on a winding road. */
const BEHIND_MS = 240_000;
/** Until I know that much of it, I am going nowhere. */
const LEAST_BEHIND_MS = 90_000;
/** Both halves of it have to point the same way, or I am turning. In degrees. */
const STRAIGHT = 45;
/** So far ahead I look, and in such steps. */
const AHEAD_S = 600;
const STEP_S = 10;

const secondsBetween = (a: Fix, b: Fix) => (b.at - a.at) / 1000;
const speedBetween = (a: Fix, b: Fix) =>
  metresBetween(a, b) / secondsBetween(a, b);

/** The track with one more position, and without what is long ago. */
export function follow(track: Track, { at, ...position }: Fix, now: number) {
  // Some devices stamp a position a little ahead of the clock of the page.
  const fix = { ...position, at: Math.min(at, now) };
  const last = track.at(-1);
  if (fix.accuracy > ROUGH_M || now - fix.at > FRESH_MS) return track;
  if (last && fix.at <= last.at) return track;
  // One of the two is wrong, and nobody knows which. So the track starts again.
  if (last && speedBetween(last, fix) > FASTEST_M_PER_S) return [fix];
  return [...track.filter((old) => fix.at - old.at <= BEHIND_MS), fix];
}

export interface Heading {
  from: Coordinates;
  /** What each second adds, in degrees. */
  step: Coordinates;
}

/** Where I am going and how fast. Null when I stand, walk or turn. */
export function headingOf(track: Track): Heading | null {
  const first = track[0];
  const last = track.at(-1);
  if (!first || !last || last.at - first.at < LEAST_BEHIND_MS) return null;
  const half = (first.at + last.at) / 2;
  const middle = track.find(({ at }) => at >= half)!;
  if (middle === last) return null;

  // Measured from end to end, so an error of some metres counts for nothing.
  const speeds = [
    speedBetween(first, middle),
    speedBetween(middle, last),
    speedBetween(first, last),
  ];
  if (Math.min(...speeds) < SLOWEST_M_PER_S) return null;
  const turn = Math.abs(
    bearingBetween(first, middle) - bearingBetween(middle, last),
  );
  if (Math.min(turn, 360 - turn) > STRAIGHT) return null;

  const seconds = secondsBetween(first, last);
  // The short way around, also over the date line.
  const east = ((last.longitude - first.longitude + 540) % 360) - 180;
  return {
    from: last,
    step: {
      latitude: (last.latitude - first.latitude) / seconds,
      longitude: east / seconds,
    },
  };
}

/** The first cell that I get to within 10 minutes and that is not open yet. */
export function nextCell(
  { from, step }: Heading,
  isOpen: (spot: Coordinates) => boolean,
): Cell | null {
  for (let seconds = 0; seconds < AHEAD_S; seconds += STEP_S) {
    const spot = {
      latitude: from.latitude + step.latitude * seconds,
      longitude: from.longitude + step.longitude * seconds,
    };
    if (!isOpen(spot)) return cellAt(spot);
  }
  return null;
}
