/**
 * How often somebody who stands just outside a place is taken for arrived:
 * `npx tsx tests/fixtures/tracks/standing.ts`. Not a test, but the reason why the
 * test stands 25 m away. The place has a radius of 100 m, and each number is the
 * share of 500 visits of ten minutes, with one position a second.
 */
import { START, step, type Target } from "@/location/arrival";

const M_PER_DEGREE = 111_195;
/** The share of its error that a position takes over from the one before. */
const KEEPS = 0.95;
const RUNS = 500;
const place: Target = {
  id: "place",
  occurrence_date: "2026-12-29",
  latitude: 0,
  longitude: 0,
  arrival_radius_m: 100,
  recorded: false,
};

/** Always the same numbers from the same seed. */
function randomFrom(seed: number) {
  let a = seed;
  const even = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const bell = () =>
    Math.sqrt(-2 * Math.log(1 - even())) * Math.cos(2 * Math.PI * even());
  return { even, bell };
}

function arrives(run: number, metres: number, error: number) {
  const { even, bell } = randomFrom(run);
  const share = error * Math.sqrt(1 - KEEPS ** 2);
  let state = START;
  let north = 0;
  let east = 0;
  for (let second = 0; second <= 600; second++) {
    north = north * KEEPS + bell() * share;
    east = east * KEEPS + bell() * share;
    const at = second * 1000;
    const fix = {
      latitude: (100 + metres + north) / M_PER_DEGREE,
      longitude: east / M_PER_DEGREE,
      accuracy: 10 + even() * 20,
      at,
    };
    const result = step(state, fix, [place], at);
    if (result.arrived.length > 0) return true;
    state = result.state;
  }
  return false;
}

const ERRORS = [5, 8, 12, 16];
console.log("Error to each side:", ERRORS.map((m) => `${m} m`).join("  "));
for (const metres of [5, 10, 15, 20, 25, 30, 40]) {
  const shares = ERRORS.map((error) => {
    let wrong = 0;
    for (let run = 0; run < RUNS; run++)
      if (arrives(run, metres, error)) wrong++;
    return `${((wrong / RUNS) * 100).toFixed(1)}%`.padStart(5);
  });
  console.log(`${metres} m outside:`.padEnd(18), shares.join("  "));
}
