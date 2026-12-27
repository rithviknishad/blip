import {
  follow,
  headingOf,
  nextCell,
  type Track,
} from "@/components/Area/auto/ahead";
import type { Fix } from "@/location/arrival";
import { cellAt, cellBounds } from "@/map/areas";
import type { Cell } from "@/types/area/area";
import type { Coordinates } from "@/types/place/place";
import { describe, expect, it } from "vitest";
import { rideFrom, type Leg } from "../../../../tests/fixtures/tracks/far";

const EAST = 90;
/** The cell of the sample world, and those to the east of it. Each is 38 km wide. */
const [HOME, FIRST, SECOND, THIRD, FOURTH] = [728, 729, 730, 731, 732].map(
  (x): Cell => `10/${x}/483`,
) as [Cell, Cell, Cell, Cell, Cell];
/** Positions come once a second. Where a hundred rides are needed, fewer do too. */
const FEWER = { every: 10 };
/** A busy machine takes thirty times as long as a free one. */
const PATIENCE = 30_000;
const { west, east, north, south } = cellBounds(HOME);
const middle = { latitude: (north + south) / 2, longitude: (west + east) / 2 };

interface Asked {
  cell: Cell;
  /** Minutes since the start. */
  at: number;
}

/** Rides along, and asks as the app does. What was asked for is taken. */
function asked(fixes: readonly Fix[], open: readonly Cell[] = [HOME]) {
  const taken = new Set(open);
  const list: Asked[] = [];
  let track: Track = [];
  for (const fix of fixes) {
    track = follow(track, fix, fix.at);
    const heading = headingOf(track);
    const cell =
      heading && nextCell(heading, (spot) => taken.has(cellAt(spot)));
    if (!cell) continue;
    taken.add(cell);
    list.push({ cell, at: fix.at / 60_000 });
  }
  return list;
}
const cells = (list: readonly Asked[]) => list.map(({ cell }) => cell);

function ride(
  legs: Leg[],
  options?: Parameters<typeof rideFrom>[2],
  from: Coordinates = middle,
) {
  const steps = rideFrom(from, legs, options);
  const entered = new Map<Cell, number>();
  for (const { spot, fix } of steps)
    if (!entered.has(cellAt(spot))) entered.set(cellAt(spot), fix.at / 60_000);
  return { fixes: steps.map(({ fix }) => fix), entered };
}

describe("a ride over three cells", () => {
  // 19 km to the edge of home, two whole cells, and into the third. A road with
  // sharper bends points to other ground now and then: tests/fixtures/tracks/unlocking.ts.
  const legs = [
    { minutes: 16, speed: 14, course: EAST, bends: 15 },
    // A traffic light in the middle of the way.
    { minutes: 2, speed: 0 },
    { minutes: 58, speed: 28, course: EAST, bends: 10 },
  ];

  it(
    "asks for each once, in time, and for no other, 100 times out of 100",
    { timeout: PATIENCE },
    () => {
      for (let seed = 1; seed <= 100; seed++) {
        const { fixes, entered } = ride(legs, { seed, ...FEWER });
        const list = asked(fixes);
        expect(cells(list), `ride ${seed}`).toEqual([FIRST, SECOND, THIRD]);
        expect([...entered.keys()]).toEqual([HOME, FIRST, SECOND, THIRD]);
        for (const { cell, at } of list) {
          const ahead = entered.get(cell)! - at;
          // The server needs about half a minute (docs/evidence/phase-3/3i.md).
          expect(ahead, `ride ${seed}, ${cell}`).toBeGreaterThan(3);
          expect(ahead, `ride ${seed}, ${cell}`).toBeLessThan(16);
        }
      }
    },
  );

  it("asks for the same with one position a second", () => {
    expect(cells(asked(ride(legs).fixes))).toEqual([FIRST, SECOND, THIRD]);
  });

  it("asks for nothing that is open", () => {
    const { fixes } = ride(legs);
    expect(cells(asked(fixes, [HOME, FIRST, THIRD]))).toEqual([SECOND]);
    expect(asked(fixes, [HOME, FIRST, SECOND, THIRD])).toEqual([]);
  });

  it("asks for the ground that I am on, when the app opens there", () => {
    const { fixes } = ride(legs);
    const [first] = asked(fixes, []);
    expect(first!.cell).toBe(HOME);
    expect(first!.at).toBeLessThan(2);
  });
});

it("asks when the edge is 10 minutes away, by bicycle and by train", () => {
  for (const speed of [5, 40]) {
    const edge = { ...middle, longitude: east };
    const { fixes, entered } = ride(
      [{ minutes: 20, speed, course: EAST }],
      { error: 5 },
      // 15 minutes before the edge.
      {
        ...edge,
        longitude: edge.longitude - (15 * 60 * speed) / 109_500,
      },
    );
    const [first] = asked(fixes);
    expect(first!.cell).toBe(FIRST);
    expect(entered.get(FIRST)! - first!.at).toBeCloseTo(10, 0);
  }
});

describe("asks for nothing", () => {
  /** As close to the locked ground as it gets, on this side of the edge. */
  const atEdge = { ...middle, longitude: east - 0.002 };

  it("while I stand, also with a bad position", { timeout: PATIENCE }, () => {
    for (const error of [5, 20, 45])
      for (let seed = 1; seed <= 20; seed++) {
        const legs = [{ minutes: 30, speed: 0 }];
        const { fixes } = ride(legs, { seed, error, ...FEWER }, atEdge);
        expect(asked(fixes)).toEqual([]);
      }
  });

  it("while I walk", () => {
    const legs = [{ minutes: 20, speed: 1.5, course: EAST, bends: 20 }];
    expect(asked(ride(legs, {}, atEdge).fixes)).toEqual([]);
  });

  it("when I turn around before it", { timeout: PATIENCE }, () => {
    // The edge is 22 minutes away, and I turn after 11.
    for (let seed = 1; seed <= 100; seed++) {
      const { fixes } = ride(
        [
          { minutes: 11, speed: 14, course: EAST, bends: 15 },
          { minutes: 11, speed: 14, course: EAST + 180, bends: 15 },
        ],
        { seed, ...FEWER },
      );
      expect(asked(fixes), `ride ${seed}`).toEqual([]);
    }
  });

  it("when I ride around in the town at the edge", () => {
    // Around four corners, each 45 seconds apart.
    const block = [0, 90, 180, 270].map((course) => ({
      minutes: 0.75,
      speed: 8,
      course,
    }));
    const { fixes } = ride(Array(10).fill(block).flat() as Leg[], {}, atEdge);
    expect(asked(fixes, [HOME])).toEqual([]);
  });

  it("when I come from there", () => {
    const legs = [{ minutes: 20, speed: 14, course: EAST + 180 }];
    const from = { ...middle, longitude: east - 0.02 };
    expect(asked(ride(legs, {}, from).fixes)).toEqual([]);
  });

  it("in a plane", () => {
    const legs = [{ minutes: 60, speed: 230, course: EAST }];
    expect(asked(ride(legs).fixes)).toEqual([]);
  });

  it("when only the position jumps", () => {
    const { fixes } = ride([{ minutes: 10, speed: 0 }]);
    const far = { latitude: middle.latitude, longitude: middle.longitude + 1 };
    // For a while it is certain to be 100 km away.
    const wrong = fixes.map((fix, second) =>
      second > 200 && second < 260 ? { ...fix, ...far } : fix,
    );
    expect(asked(wrong)).toEqual([]);
  });
});

describe("one position", () => {
  const { fixes } = ride([{ minutes: 5, speed: 20, course: EAST }]);
  const track = fixes.reduce<Track>((all, fix) => follow(all, fix, fix.at), []);
  const last = track.at(-1)!;
  const next = { ...last, at: last.at + 1000 };

  it("counts when it is new and good", () => {
    expect(follow(track, next, next.at).at(-1)).toEqual(next);
  });

  it.each([
    ["old", next, next.at + 40_000],
    ["rough", { ...next, accuracy: 300 }, next.at],
    ["there already", last, last.at],
    ["from before", { ...next, at: last.at - 5000 }, last.at],
  ])("does not count when it is %s", (_name, fix, now) => {
    expect(follow(track, fix, now)).toBe(track);
  });

  it("may be stamped a little ahead of the clock", () => {
    const early = { ...next, at: next.at + 700 };
    expect(follow(track, early, next.at).at(-1)!.at).toBe(next.at);
  });

  it("is forgotten after some minutes", () => {
    expect(last.at - track[0]!.at).toBeLessThanOrEqual(240_000);
    const later = { ...last, at: last.at + 10 * 60_000 };
    expect(follow(track, later, later.at)).toEqual([later]);
  });
});

it("finds the way over the date line", () => {
  // It is 5 km away, so half of the ride is on the other side.
  const from = { latitude: -16.8, longitude: 179.95 };
  const { fixes } = ride([{ minutes: 10, speed: 20, course: EAST }], {}, from);
  expect(cellAt(from)).toBe("10/1023/560");
  expect(cellAt(fixes.at(-1)!)).toBe("10/0/560");
  expect(cells(asked(fixes, ["10/1023/560"]))).toEqual(["10/0/560"]);
});

it("never says a cell beyond the next one first", () => {
  // At 90 m a second, two edges are less than 10 minutes away.
  const from = { ...middle, longitude: east - 0.1 };
  const { fixes } = ride(
    [{ minutes: 5, speed: 90, course: EAST }],
    undefined,
    from,
  );
  expect(cells(asked(fixes))).toEqual([FIRST, SECOND]);
  expect(cells(asked(fixes))).not.toContain(FOURTH);
});
