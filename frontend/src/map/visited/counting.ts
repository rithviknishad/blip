/**
 * Which positions say where I was. Pure. The rules are those of an arrival
 * (`location/arrival.ts`): fresh, good to 60 m, and no jump. One is added: I
 * was slow enough to be there, and not only to fly over it.
 */
import { metresBetween } from "@/lib/geo";
import {
  FRESH_MS,
  step,
  type ArrivalState,
  type Fix,
} from "@/location/arrival";

const FASTEST_M_PER_S = 40;

/**
 * Takes in one position. `here` is where I was, or null when it does not count.
 * How fast I am takes two positions. So the first one, and the first after a
 * gap, only start to measure.
 */
export function countPosition(state: ArrivalState, fix: Fix, now: number) {
  const { last: before } = state;
  const { state: next } = step(state, fix, [], now);
  const { last } = next;
  const measured =
    before && last && last !== before && last.at - before.at <= FRESH_MS;
  const slow =
    measured &&
    metresBetween(before, last) <
      (FASTEST_M_PER_S * (last.at - before.at)) / 1000;
  return { state: next, here: slow ? last : null };
}
