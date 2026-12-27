import { metresBetween } from "@/lib/geo";
import type { Found, LngLat } from "@/map/route/findWay";
import { Guide, type Drawn } from "@/map/route/guide";
import { spot } from "@/map/route/line";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const DEGREE = 111_194.93;
const at = (east: number, north: number): LngLat => [
  east / DEGREE,
  north / DEGREE,
];
const position = (east: number, north: number, accuracy = 10) => ({
  ...spot(at(east, north)),
  accuracy,
});
const metresOf = ([x, y]: LngLat) => [
  Math.round(x * DEGREE),
  Math.round(y * DEGREE),
];

/** 20 m from the user to the street, 1000 m east, 500 m north, 30 m to the goal. */
const GOAL = spot(at(1030, 500));
const WAY = [at(0, 20), at(1000, 20), at(1000, 500)];

let drawn: Drawn | null;
let answers: Found[];
let guide: Guide;
const find = vi.fn(
  async (
    ..._asked: [from: object, to: object, signal: AbortSignal]
  ): Promise<Found> => {
    const found = answers.shift() ?? WAY;
    await new Promise((resolve) => setTimeout(resolve, 100));
    return found;
  },
);
const searches = () => find.mock.calls.length;
/** Lets time pass. */
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Positions, one each second, as a phone gives them. */
async function stay(seconds: number, ...where: Parameters<typeof position>) {
  for (let i = 0; i < seconds; i++) {
    guide.moveTo(position(...where));
    await wait(1000);
  }
}
/** The mission starts, and the first way is there. */
async function start(...found: Found[]) {
  answers = found;
  guide.moveTo(position(0, 0));
  guide.goTo(GOAL);
  await wait(100);
}

beforeEach(() => {
  vi.useFakeTimers();
  find.mockClear();
  drawn = null;
  answers = [];
  guide = new Guide((next) => (drawn = next), find);
  guide.mapChanged();
});
afterEach(() => {
  guide.stop();
  vi.useRealTimers();
});

describe("the way", () => {
  it("is drawn when it is found, with a dotted bit at both ends", async () => {
    guide.moveTo(position(0, 0));
    expect(searches()).toBe(0);
    guide.goTo(GOAL);
    expect(drawn).toBeNull();
    await wait(100);
    expect(drawn?.goal).toEqual(GOAL);
    expect(drawn?.toStreet.map(metresOf)).toEqual([
      [0, 0],
      [0, 20],
    ]);
    expect(drawn?.way.map(metresOf)).toEqual(WAY.map(metresOf));
    expect(drawn?.fromStreet.map(metresOf)).toEqual([
      [1000, 500],
      [1030, 500],
    ]);
    expect(drawn?.metres).toBeCloseTo(20 + 1000 + 480 + 30, 0);
    expect(metresOf(drawn!.middle)).toEqual([745, 20]);
  });

  it("waits for a position", async () => {
    guide.goTo(GOAL);
    await wait(1000);
    expect(searches()).toBe(0);
    guide.moveTo(position(0, 0));
    await wait(100);
    expect(drawn?.metres).toBeGreaterThan(1500);
  });

  it("loses what lies behind, and stays the same line", async () => {
    await start();
    const { id } = drawn!;
    guide.moveTo(position(600, 25));
    expect(drawn?.way.map(metresOf)).toEqual([
      [600, 20],
      [1000, 20],
      [1000, 500],
    ]);
    expect(drawn?.metres).toBeCloseTo(5 + 400 + 480 + 30, 0);
    expect(drawn?.id).toBe(id);
    await wait(60_000);
    expect(searches()).toBe(1);
  });

  it("waits until the map knows what is unlocked", async () => {
    guide = new Guide((next) => (drawn = next), find);
    guide.moveTo(position(0, 0));
    guide.goTo(GOAL);
    guide.moveTo(position(1, 0));
    await wait(1000);
    expect(searches()).toBe(0);
    expect(drawn).toBeNull();
    guide.mapChanged();
    await wait(100);
    expect(searches()).toBe(1);
    expect(drawn?.metres).toBeGreaterThan(1500);
  });

  it("knows on which side of a street that comes back the user is", async () => {
    await start([at(0, 0), at(1000, 0), at(1000, 60), at(0, 60)]);
    for (const [east, north] of [
      [500, 0],
      [1000, 0],
      [1000, 60],
      [800, 60],
      [600, 60],
    ] as const)
      guide.moveTo(position(east, north));
    // Now a position that is a little nearer to the way out.
    guide.moveTo(position(580, 28));
    expect(drawn?.way.map(metresOf)).toEqual([
      [580, 60],
      [0, 60],
    ]);
  });

  it("has only dots left when the user goes from the street to the goal", async () => {
    await start([at(0, 20), at(1000, 20), at(1000, 200)]);
    for (const north of [100, 190, 300, 400])
      guide.moveTo(position(1000 + north / 25, north));
    // 300 m between the last street and the goal, and 100 of them to go.
    expect(drawn?.way).toEqual([]);
    expect(drawn?.toStreet).toEqual([]);
    expect(drawn?.fromStreet.map(metresOf)).toEqual([
      [1016, 400],
      [1030, 500],
    ]);
    expect(drawn?.metres).toBeCloseTo(105, -1);
    await stay(60, 1020, 400);
    expect(searches()).toBe(1);
  });

  it("is never shorter than the straight line", async () => {
    await start();
    for (let east = 0; east <= 1000; east += 50) {
      const here = position(east, east % 100);
      guide.moveTo(here);
      expect(drawn!.metres!).toBeGreaterThanOrEqual(metresBetween(here, GOAL));
    }
  });

  it("is looked for anew for another place, and gone without one", async () => {
    await start();
    const { id } = drawn!;
    guide.goTo({ ...GOAL });
    expect(searches()).toBe(1);
    guide.goTo(spot(at(0, 900)));
    expect(drawn).toBeNull();
    await wait(100);
    expect(searches()).toBe(2);
    expect(drawn?.id).not.toBe(id);
    guide.goTo(null);
    expect(drawn).toBeNull();
  });

  it("to another place is not mixed up with one that is found late", async () => {
    guide.moveTo(position(0, 0));
    guide.goTo(GOAL);
    await wait(50);
    guide.goTo(spot(at(0, 900)));
    await wait(60);
    expect(drawn).toBeNull();
    await wait(50);
    expect(drawn?.goal).toEqual(spot(at(0, 900)));
  });

  it("does not come late for a mission that is over", async () => {
    guide.moveTo(position(0, 0));
    guide.goTo(GOAL);
    const [, , signal] = find.mock.lastCall!;
    guide.goTo(null);
    expect(signal.aborted).toBe(true);
    await wait(1000);
    expect(drawn).toBeNull();
  });
});

describe("a user who leaves the way", () => {
  it("gets a new one after 10 seconds, and it is a new line", async () => {
    await start();
    await stay(20, 300, 20);
    const { id } = drawn!;
    // 80 m from the street, from now on.
    await stay(9, 300, 100);
    expect(searches()).toBe(1);
    await stay(2, 300, 100);
    expect(searches()).toBe(2);
    expect(drawn?.id).not.toBe(id);
    expect(find.mock.lastCall![0]).toMatchObject(spot(at(300, 100)));
  });

  it("gets it even when the phone gives no other position", async () => {
    await start();
    await stay(20, 300, 20);
    guide.moveTo(position(300, 100));
    await wait(9_900);
    expect(searches()).toBe(1);
    await wait(200);
    expect(searches()).toBe(2);
  });

  it("gets none within 60 m, or when they are back in time", async () => {
    await start();
    await stay(30, 300, 75);
    await stay(8, 300, 100);
    await stay(1, 300, 30);
    await stay(8, 300, 100);
    await stay(30, 300, 30);
    expect(searches()).toBe(1);
  });

  it("gets none for a position that is only rough", async () => {
    await start();
    await stay(30, 300, 320, 400);
    expect(searches()).toBe(1);
  });

  it("gets no other one while they stay in a field, far from the street", async () => {
    guide.moveTo(position(300, 220));
    guide.goTo(GOAL);
    await wait(100);
    const { id } = drawn!;
    expect(drawn?.metres).toBeGreaterThan(200 + 700);
    await stay(60, 310, 215);
    expect(searches()).toBe(1);
    expect(drawn?.id).toBe(id);
    expect(drawn?.toStreet.map(metresOf)[0]).toEqual([310, 215]);
  });

  it("gets one at most every 15 seconds", async () => {
    await start();
    // Away from every way that is found, 10 metres a second.
    const times: number[] = [];
    for (let second = 0; second < 70; second++) {
      const before = searches();
      await stay(1, 300, 600 + 10 * second);
      if (searches() > before) times.push(second);
    }
    expect(times.length).toBeGreaterThanOrEqual(3);
    expect(times.length).toBeLessThanOrEqual(4);
    times.forEach((time, i) => {
      if (i) expect(time - times[i - 1]!).toBeGreaterThanOrEqual(15);
    });
  });

  it("keeps the old line until the new one is there", async () => {
    await start();
    await stay(20, 300, 20);
    await stay(10, 300, 100);
    const { id } = drawn!;
    await wait(50);
    expect(searches()).toBe(2);
    expect(drawn?.id).toBe(id);
    expect(drawn?.metres).not.toBeNull();
  });
});

describe("without a way", () => {
  it.each(["none", "late"] as const)(
    "there is the straight line, from the user: %s",
    async (found) => {
      await start(found);
      expect(drawn).toMatchObject({
        toStreet: [],
        fromStreet: [],
        metres: null,
      });
      expect(drawn?.way.map(metresOf)).toEqual([
        [0, 0],
        [1030, 500],
      ]);
      guide.moveTo(position(103, 50));
      expect(drawn?.way.map(metresOf)[0]).toEqual([103, 50]);
      expect(metresOf(drawn!.middle)).toEqual([567, 275]);
    },
  );

  it("there is the straight line when the search breaks", async () => {
    find.mockRejectedValueOnce(new Error("No worker"));
    await start();
    expect(drawn?.metres).toBeNull();
  });

  it("the streets are used as soon as their area is unlocked", async () => {
    await start("none");
    const { id } = drawn!;
    await wait(60_000);
    expect(searches()).toBe(1);
    guide.mapChanged();
    await wait(100);
    expect(drawn?.metres).toBeGreaterThan(1500);
    expect(drawn?.id).not.toBe(id);
    // Another area does not change a way that is there.
    guide.mapChanged();
    expect(searches()).toBe(2);
  });

  it("a search that finds nothing again does not draw the line anew", async () => {
    await start("none", "none");
    const { id } = drawn!;
    await stay(30, 100, 400);
    // Now the straight line is measured from there, and they stand on it.
    expect(searches()).toBe(2);
    expect(drawn?.metres).toBeNull();
    expect(drawn?.id).toBe(id);
  });

  it("a search that took too long is tried again, and not for ever", async () => {
    await start("late", "late", "late", "late");
    await wait(14_000);
    expect(searches()).toBe(1);
    await wait(1_500);
    expect(searches()).toBe(2);
    await wait(120_000);
    expect(searches()).toBe(3);
    expect(drawn?.metres).toBeNull();
  });
});
