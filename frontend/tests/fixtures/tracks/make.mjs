/**
 * Writes the two tracks of this folder: `node tests/fixtures/tracks/make.mjs`.
 *
 * Both are invented. They go in straight lines between places of the sample
 * world, on Tuesday 29 December, when the post office, the gallery and the market
 * are open. The numbers are random but always the same. What a track has to
 * prove is in its `note`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { format } from "prettier";

const here = import.meta.dirname;
const world = JSON.parse(
  readFileSync(
    join(here, "../../../../docs/contracts/sample-world.json"),
    "utf8",
  ),
);
const M_PER_DEGREE = 111_195;

/** A spot, in metres east and north of a place. */
function near(key, east = 0, north = 0) {
  const place = world.places.find((item) => item.key === key);
  return {
    latitude: place.latitude + north / M_PER_DEGREE,
    longitude:
      place.longitude +
      east / (M_PER_DEGREE * Math.cos((place.latitude * Math.PI) / 180)),
  };
}

/** Always the same numbers from the same seed, evenly between 0 and 1. */
function randomFrom(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

class Track {
  fixes = [];
  second = 0;

  constructor(start, seed) {
    this.at = start;
    this.random = randomFrom(seed);
    // The error of a phone wanders slowly. It does not start again each second.
    this.drift = { east: 0, north: 0 };
  }

  bell() {
    const { random } = this;
    return (
      Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
    );
  }

  /** One second at `spot`. `seen` is what the phone says instead. */
  tick(spot, { seen = spot, accuracy, silent = false } = {}) {
    this.at = spot;
    for (const side of ["east", "north"])
      this.drift[side] = this.drift[side] * 0.95 + this.bell() * 1.6;
    if (!silent) {
      const cos = Math.cos((spot.latitude * Math.PI) / 180);
      this.fixes.push([
        this.second,
        Number((seen.latitude + this.drift.north / M_PER_DEGREE).toFixed(6)),
        Number(
          (seen.longitude + this.drift.east / (M_PER_DEGREE * cos)).toFixed(6),
        ),
        accuracy ?? Math.round(8 + this.random() * 14),
      ]);
    }
    this.second++;
  }

  stay(seconds, how) {
    for (let i = 0; i < seconds; i++) this.tick(this.at, how);
  }

  go(to, speed, how) {
    const from = this.at;
    const cos = Math.cos((from.latitude * Math.PI) / 180);
    const metres =
      M_PER_DEGREE *
      Math.hypot(
        to.latitude - from.latitude,
        (to.longitude - from.longitude) * cos,
      );
    const seconds = Math.ceil(metres / speed);
    for (let i = 1; i <= seconds; i++)
      this.tick(
        {
          latitude:
            from.latitude + ((to.latitude - from.latitude) * i) / seconds,
          longitude:
            from.longitude + ((to.longitude - from.longitude) * i) / seconds,
        },
        how,
      );
  }
}

async function write(name, starts_at, note, arrivals, { fixes }) {
  const text = JSON.stringify({ note, starts_at, arrivals, fixes });
  writeFileSync(
    join(here, `${name}.json`),
    await format(text, { parser: "json" }),
  );
  console.log(`${name}.json: ${fixes.length} positions`);
}

const WALK = 1.4;
const walk = new Track(near("post", 125, -160), 1);
walk.go(near("post", 125, -20), WALK);
// Between houses: rough, as the phone says itself, and right on the post office.
walk.go(near("post", 125, 20), WALK, { seen: near("post"), accuracy: 200 });
walk.go(near("gallery"), WALK);
walk.stay(60);
// Says that it is good, and is 2 km away: at the market stall, for 24 seconds.
walk.stay(24, { seen: near("market"), accuracy: 12 });
walk.stay(40);
walk.go(near("gallery", -30, 80), WALK);
walk.go(near("nets", 40, -60), WALK, { silent: true });
walk.go(near("nets"), WALK);
walk.stay(50);
await write(
  "walk",
  "2026-12-29T11:00:00+05:30",
  "On foot past the post office, 125 m away, to the gallery and then the viewpoint. " +
    "Beside the post office the position is only good to 200 m, and lands on it. " +
    "In the gallery it jumps to the market for 24 seconds. " +
    "Before the viewpoint nothing comes for a while, as in a tunnel.",
  ["gallery", "viewpoint"],
  walk,
);

const RIDE = 11;
const ride = new Track(near("garden", 180, 700), 2);
ride.go(near("garden", 30, 100), RIDE);
ride.go(near("garden", 30, -100), RIDE);
ride.go(near("garden", -500, -450), RIDE);
ride.stay(15);
ride.go(near("garden", -1000, -750), RIDE, { silent: true });
// Out of the tunnel: rough, as the phone says itself, and still at the garden.
ride.go(near("garden", -1240, -880), RIDE, {
  seen: near("garden"),
  accuracy: 200,
});
ride.go(near("market", 500, 235), RIDE);
// Says that it is good, and is 2 km away: at the garden, for 24 seconds.
ride.go(near("market", 260, 125), RIDE, { seen: near("garden"), accuracy: 12 });
ride.go(near("market", 150, 80), RIDE);
ride.go(near("market", 20, 10), 5);
ride.stay(60);
await write(
  "ride",
  "2026-12-29T11:30:00+05:30",
  "By scooter through the community garden without a stop, then a red light and a " +
    "tunnel, to the market. " +
    "After the tunnel the position is only good to 200 m, and lands on the garden. " +
    "Shortly before it the position jumps back to the garden for 24 seconds.",
  ["stall"],
  ride,
);
