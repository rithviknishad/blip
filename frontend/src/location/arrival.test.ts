import { sampleWorldAt } from "@/ai/testWorld";
import { metresBetween } from "@/lib/geo";
import {
  START,
  step,
  type ArrivalState,
  type Fix,
  type Target,
} from "@/location/arrival";
import { targetsOf } from "@/location/targets";
import { fixesOf, trackOf, type Track } from "@/location/track";
import type { Coordinates } from "@/types/place/place";
import sampleWorld from "@contracts/sample-world.json";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const GARDEN = sampleWorld.places.find(({ key }) => key === "garden")!;
const NOON = Date.parse("2026-12-29T12:00:00+05:30");
const M_PER_DEGREE = 111_195;

const target = (patch: Partial<Target> = {}): Target => ({
  id: "garden",
  occurrence_date: "2026-12-29",
  latitude: GARDEN.latitude,
  longitude: GARDEN.longitude,
  arrival_radius_m: 100,
  recorded: false,
  ...patch,
});

/** A spot so many metres north, and east, of the garden. */
const spot = (north: number, east = 0): Coordinates => ({
  latitude: GARDEN.latitude + north / M_PER_DEGREE,
  longitude:
    GARDEN.longitude +
    east / (M_PER_DEGREE * Math.cos((GARDEN.latitude * Math.PI) / 180)),
});
const fix = (second: number, north: number, accuracy = 10): Fix => ({
  ...spot(north),
  accuracy,
  at: NOON + second * 1000,
});
/** Positions at one distance from the garden, in the given seconds. */
const at = (north: number, seconds: readonly number[], accuracy?: number) =>
  seconds.map((second) => fix(second, north, accuracy));
const from = (first: number, last: number) =>
  Array.from({ length: last - first + 1 }, (_, i) => first + i);

/** What comes of all positions, each one handed over at once unless `late`. */
function play(fixes: readonly Fix[], targets = [target()], late = 0) {
  let state: ArrivalState = START;
  const arrived: { id: string; second: number }[] = [];
  const left: { id: string; second: number }[] = [];
  for (const item of fixes) {
    const result = step(state, item, targets, item.at + late);
    state = result.state;
    const second = (item.at - NOON) / 1000;
    arrived.push(...result.arrived.map((id) => ({ id, second })));
    left.push(...result.left.map((id) => ({ id, second })));
  }
  return { state, arrived, left };
}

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

describe("arriving", () => {
  it("needs 20 seconds inside", () => {
    expect(play(at(50, from(0, 19))).arrived).toEqual([]);
    expect(play(at(50, from(0, 60))).arrived).toEqual([
      { id: "garden", second: 20 },
    ]);
  });

  it("needs three positions inside", () => {
    expect(play(at(50, [0, 25])).arrived).toEqual([]);
    expect(play(at(50, [0, 12, 25])).arrived).toHaveLength(1);
  });

  it("starts again after one position outside", () => {
    const fixes = [
      ...at(90, from(0, 15)),
      fix(16, 110),
      ...at(90, from(17, 36)),
    ];
    expect(play(fixes).arrived).toEqual([]);
    expect(play([...fixes, fix(37, 90)]).arrived).toHaveLength(1);
  });

  it("starts again after a gap, so passing by twice is no stay", () => {
    expect(play(at(50, [0, 1, 2, 7200])).arrived).toEqual([]);
    expect(play(at(50, [0, 1, 2, 33, 40, 54])).arrived).toHaveLength(1);
  });

  it("leaves out a rough position, which breaks nothing either", () => {
    const small = [target({ arrival_radius_m: 40 })];
    expect(play(at(0, from(0, 60), 60), small).arrived).toEqual([]);
    expect(play(at(0, from(0, 60), 59), small).arrived).toHaveLength(1);
    const fixes = [
      ...at(50, from(0, 9)),
      ...at(190, from(10, 14), 200),
      ...at(50, from(15, 20)),
    ];
    expect(play(fixes).arrived).toEqual([{ id: "garden", second: 20 }]);
  });

  it("takes a rougher position for a larger place, up to its radius", () => {
    const park = [target({ arrival_radius_m: 300 })];
    expect(play(at(50, from(0, 60), 250), park).arrived).toHaveLength(1);
    expect(play(at(50, from(0, 60), 300), park).arrived).toEqual([]);
  });

  it("leaves out a position that is older than 30 seconds", () => {
    const stay = at(50, from(0, 60));
    expect(play(stay, undefined, 30_000).arrived).toHaveLength(1);
    expect(play(stay, undefined, 30_001).arrived).toEqual([]);
  });

  it("does not count one position twice", () => {
    expect(play(at(50, [0, 25, 25, 25])).arrived).toEqual([]);
  });

  it("takes a position from a device clock that is ahead", () => {
    expect(play(at(50, from(0, 60)), undefined, -5000).arrived).toHaveLength(1);
  });
});

describe("a jump", () => {
  it("is left out, even if it stays for a while", () => {
    // 2 km in a second. At 70 m/s that takes more than 28 seconds.
    const fixes = [
      ...at(2000, from(0, 5)),
      ...at(0, from(6, 30)),
      ...at(2000, from(31, 40)),
    ];
    expect(play(fixes).arrived).toEqual([]);
    // The same stay, without a position before it to jump from.
    expect(play(fixes.slice(6)).arrived).toHaveLength(1);
  });

  it("does not break a stay", () => {
    const fixes = [
      ...at(50, from(0, 9)),
      fix(10, 900),
      ...at(50, from(11, 20)),
    ];
    expect(play(fixes).arrived).toHaveLength(1);
  });

  it("is not measured from a rough position", () => {
    const fixes = [fix(0, 3000, 500), ...at(50, from(1, 21))];
    expect(play(fixes).arrived).toHaveLength(1);
  });

  it("does not hold back the truth for long when the first position was wrong", () => {
    const fixes = [fix(0, 90_000), ...at(50, from(1, 60))];
    expect(play(fixes).arrived).toEqual([{ id: "garden", second: 51 }]);
  });
});

describe("leaving", () => {
  const stay = at(50, from(0, 30));

  it("needs three positions in a row beyond 1.5 times the radius", () => {
    // Walking out takes a moment, or it would be a jump.
    const gone = (...seconds: number[]) =>
      play([...stay, fix(32, 145), ...at(155, seconds)]).left;
    expect(play([...stay, ...at(145, from(32, 60))]).left).toEqual([]);
    expect(gone(33, 34)).toEqual([]);
    expect(gone(33, 34, 35)).toEqual([{ id: "garden", second: 35 }]);
    const wavering = [...at(155, [33, 34]), fix(35, 145), ...at(155, [36, 37])];
    expect(play([...stay, fix(32, 145), ...wavering]).left).toEqual([]);
  });

  it("is not noticed where nobody has arrived", () => {
    expect(play(at(155, from(0, 60))).left).toEqual([]);
  });
});

describe("one arrival for each turn of a mission", () => {
  it("is not followed by another one after leaving", () => {
    const fixes = [
      ...at(50, from(0, 30)),
      ...at(200, from(40, 60)),
      ...at(50, from(70, 130)),
    ];
    const { arrived, left } = play(fixes);
    expect(arrived).toHaveLength(1);
    expect(left).toHaveLength(1);
  });

  it("is remembered while the mission is no target", () => {
    const { state } = play(at(50, from(0, 30)));
    const without = step(state, fix(31, 50), [], NOON + 31_000).state;
    let later = without;
    for (const item of at(50, from(32, 90))) {
      const result = step(later, item, [target()], item.at);
      later = result.state;
      expect(result.arrived).toEqual([]);
    }
  });

  it("is not made when the events have one already", () => {
    const known = [target({ recorded: true })];
    expect(play(at(50, from(0, 60)), known).arrived).toEqual([]);
  });

  it("comes again for the next turn", () => {
    const { state } = play(at(50, from(0, 30)));
    const next = [target({ occurrence_date: "2027-01-01" })];
    let later = state;
    const arrived: string[] = [];
    for (const item of at(50, from(31, 60))) {
      const result = step(later, item, next, item.at);
      later = result.state;
      arrived.push(...result.arrived);
    }
    expect(arrived).toEqual(["garden"]);
  });
});

describe("the tracks", () => {
  const readTrack = (name: string) =>
    JSON.parse(
      readFileSync(
        join(import.meta.dirname, `../../tests/fixtures/tracks/${name}.json`),
        "utf8",
      ),
    ) as Track;
  const keyOf = (id: string) =>
    sampleWorld.missions.find((mission) => mission.id === id)!.key;

  it.each(["walk", "ride"])(
    "%s gives exactly the arrivals that its file names, 100 times out of 100",
    (name) => {
      const track = readTrack(name);
      const world = sampleWorldAt(track.starts_at.slice(0, 16));
      const targets = targetsOf(world, []);
      expect(targets.length).toBeGreaterThan(track.arrivals.length);
      for (let run = 0; run < 100; run++) {
        // The first run is the track itself. The others lose one position in
        // ten, and move the rest by a few metres.
        const { even, bell } = randomFrom(run);
        const fixes = fixesOf(track)
          .filter(() => run === 0 || even() > 0.1)
          .map((item) =>
            run === 0
              ? item
              : {
                  ...item,
                  latitude: item.latitude + (bell() * 3) / M_PER_DEGREE,
                  longitude: item.longitude + (bell() * 3) / M_PER_DEGREE,
                },
          );
        const arrived = play(fixes, targets).arrived.map(({ id }) => keyOf(id));
        expect(arrived, `run ${run}`).toEqual(track.arrivals);
      }
    },
  );

  /**
   * Ten minutes at one spot outside the garden, 100 times. `keeps` is how much
   * of its error a position takes over from the one before. One in twenty is
   * 200 m wrong. Returns how many of the good ones were inside.
   */
  function standOutside(metres: number, error: number, keeps: number) {
    let inside = 0;
    const share = error * Math.sqrt(1 - keeps ** 2);
    for (let run = 0; run < 100; run++) {
      const { even, bell } = randomFrom(run);
      let north = 0;
      let east = 0;
      const fixes = from(0, 600).map((second): Fix => {
        north = north * keeps + bell() * share;
        east = east * keeps + bell() * share;
        const wide = even() < 0.05 ? 200 : 0;
        return {
          ...spot(100 + metres + north + bell() * wide, east + bell() * wide),
          accuracy: wide || 10 + even() * 20,
          at: NOON + second * 1000,
        };
      });
      expect(play(fixes).arrived, `run ${run}`).toEqual([]);
      inside += fixes.filter(
        (item) => item.accuracy < 60 && metresBetween(item, target()) <= 100,
      ).length;
    }
    return inside;
  }

  it("standing 5 m outside for ten minutes gives none, when the error is new each second", () => {
    // Or the noise would prove nothing.
    expect(standOutside(5, 10, 0)).toBeGreaterThan(10_000);
  });

  it("standing 25 m outside for ten minutes gives none, when the error wanders slowly", () => {
    // Closer than this, a slow error can lie inside for 20 seconds. How often:
    // docs/evidence/phase-3/3a.md.
    expect(standOutside(25, 8, 0.95)).toBeGreaterThan(10);
  });

  it("can be recorded and read again", () => {
    const fixes = at(50, [0, 1, 2.5], 12.34);
    const track = trackOf(fixes);
    expect(track.starts_at).toBe("2026-12-29T06:30:00.000Z");
    expect(track.fixes[2]).toEqual([
      2.5,
      Number(fixes[2].latitude.toFixed(6)),
      GARDEN.longitude,
      12.3,
    ]);
    expect(fixesOf(track).map((item) => item.at)).toEqual(
      fixes.map((item) => item.at),
    );
    expect(trackOf([]).fixes).toEqual([]);
  });
});
