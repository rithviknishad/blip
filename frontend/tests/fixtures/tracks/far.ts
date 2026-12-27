/**
 * Long rides, made up while the test runs: a file with them would be large. The
 * numbers are random but always the same. No ride follows a real road.
 */
import type { Fix } from "@/location/arrival";
import type { Coordinates } from "@/types/place/place";

const M_PER_DEGREE = 111_195;
/** The share of its error that a position takes over from the one before. */
const KEEPS = 0.95;

export interface Leg {
  minutes: number;
  /** Metres a second. */
  speed: number;
  /** Where to, in degrees: 0 is north, 90 is east. */
  course?: number;
  /** How far the road turns away from the course, in degrees, about every 2 km. */
  bends?: number;
}

function randomFrom(seed: number) {
  let a = seed;
  const even = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return () =>
    Math.sqrt(-2 * Math.log(1 - even())) * Math.cos(2 * Math.PI * even());
}

export interface Step {
  /** What the phone says. */
  fix: Fix;
  /** Where it is. */
  spot: Coordinates;
}

/** One position every `every` seconds, with an error of about `error` metres. */
export function rideFrom(
  start: Coordinates,
  legs: readonly Leg[],
  { seed = 1, every = 1, error = 8 } = {},
): Step[] {
  const bell = randomFrom(seed);
  const steps: Step[] = [];
  let { latitude, longitude } = start;
  let [at, bend, north, east] = [0, 0, 0, 0];
  const move = (from: Coordinates, up: number, right: number) => ({
    latitude: from.latitude + up / M_PER_DEGREE,
    longitude:
      ((from.longitude +
        right / (M_PER_DEGREE * Math.cos((from.latitude * Math.PI) / 180)) +
        540) %
        360) -
      180,
  });
  for (const { minutes, speed, course = 0, bends = 0 } of legs)
    for (let second = 0; second < minutes * 60; second += every) {
      const metres = speed * every;
      const stays = Math.exp(-metres / 2000);
      bend = bend * stays + bends * Math.sqrt(1 - stays ** 2) * bell();
      const way = ((course + bend) * Math.PI) / 180;
      const spot = move(
        { latitude, longitude },
        metres * Math.cos(way),
        metres * Math.sin(way),
      );
      ({ latitude, longitude } = spot);
      at += every * 1000;
      const share = error * Math.sqrt(1 - KEEPS ** 2);
      north = north * KEEPS + share * bell();
      east = east * KEEPS + share * bell();
      const fix = { ...move(spot, north, east), accuracy: error * 2, at };
      steps.push({ fix, spot });
    }
  return steps;
}
