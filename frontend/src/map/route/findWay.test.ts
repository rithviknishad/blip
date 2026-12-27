import { metresBetween } from "@/lib/geo";
import { cellRect } from "@/map/areas";
import { bandOf, findWay, type Found, type LngLat } from "@/map/route/findWay";
import { lengthOf, lineOf, spot } from "@/map/route/line";
import { searcher, type Message } from "@/map/route/searcher";
import { TILE, toUnits } from "@/map/route/units";
import { forgetFiles, setUnlocked } from "@/map/tiles";
import type { Coordinates } from "@/types/place/place";
import sampleWorld from "@contracts/sample-world.json";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("maplibre-gl", () => ({ addProtocol: vi.fn() }));

const server = vi.hoisted(() => ({ isDown: false, wait: 0 }));
// The city file of the browser tests, without a server.
vi.mock("@/map/firstTiles", () => ({
  KeptSource: class {
    private readonly url: string;
    constructor(url: string) {
      this.url = url;
    }
    getKey() {
      return this.url;
    }
    async getBytes(offset: number, length: number) {
      if (server.isDown) throw new Error("Bad response code: 503");
      if (server.wait) await new Promise((go) => setTimeout(go, server.wait));
      const path = join(
        import.meta.dirname,
        "../../../tests/fixtures",
        this.url,
      );
      const bytes = readFileSync(path).subarray(offset, offset + length);
      return { data: new Uint8Array(bytes).buffer };
    }
  },
}));

/** Does what the real worker does, in the same thread. */
class NearWorker {
  static asked: Message[] = [];
  static running = 0;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  private readonly take = searcher();
  constructor() {
    NearWorker.running++;
  }
  postMessage(message: Message) {
    NearWorker.asked.push(message);
    const data = this.take(message);
    if (data !== undefined) setTimeout(() => this.onmessage?.({ data }));
  }
  terminate() {
    NearWorker.running--;
  }
}
const start = () => new NearWorker() as unknown as Worker;
const questions = () =>
  NearWorker.asked.flatMap((message) => ("by" in message ? message.by : []));
const tilesSent = () =>
  NearWorker.asked.flatMap((message) =>
    "tile" in message ? `${message.x}/${message.y}` : [],
  );

const HERE = sampleWorld.position;
const place = (key: string) =>
  sampleWorld.places.find((one) => one.key === key)! as Coordinates;
const look = (from: Coordinates, to: Coordinates) =>
  findWay(from, to, new AbortController().signal, start);
const isWay = (found: Found): found is LngLat[] => typeof found !== "string";

/** All of it, with the bits from the user to the street and on to the goal. */
function lengthFrom(from: Coordinates, found: Found, to: Coordinates) {
  if (!isWay(found)) throw new Error(`No way: ${found}`);
  return (
    metresBetween(from, spot(found[0]!)) +
    lengthOf(lineOf(found)) +
    metresBetween(spot(found.at(-1)!), to)
  );
}

/** The area of the sample world, as the browser tests have it. */
const AREA = { rect: cellRect("10/728/483"), url: "map.pmtiles" };

beforeEach(() => {
  forgetFiles();
  server.isDown = false;
  server.wait = 0;
  setUnlocked([AREA]);
  NearWorker.asked = [];
  NearWorker.running = 0;
});
afterEach(() => {
  // Whatever happened, no worker is left behind.
  expect(NearWorker.running).toBe(0);
});

describe("in the sample world", () => {
  it.each(["jetty", "promenade", "garden", "post", "gallery", "nets"])(
    "finds the way to: %s",
    async (key) => {
      const goal = place(key);
      const straight = metresBetween(HERE, goal);
      const length = lengthFrom(HERE, await look(HERE, goal), goal);
      expect(length).toBeGreaterThanOrEqual(straight);
      expect(length).toBeLessThan(1.6 * straight);
    },
  );

  it("walks up to 3 km, and drives when it is farther", async () => {
    await look(HERE, place("jetty"));
    expect(questions()).toEqual(["foot"]);
    NearWorker.asked = [];
    // 4.6 km. The bridges are not in this small file, so no car gets there.
    expect(isWay(await look(HERE, place("post")))).toBe(true);
    expect(questions()).toEqual(["car", "car", "foot"]);
    // No tile was sent twice.
    expect(new Set(tilesSent()).size).toBe(tilesSent().length);
  });
});

describe("the straight line stays", () => {
  it("where the start or the goal is locked", async () => {
    setUnlocked([]);
    expect(await look(HERE, place("jetty"))).toBe("none");
    // Only the goal: the area next to it is locked.
    setUnlocked([AREA]);
    const locked = { latitude: 9.98, longitude: 76.31 };
    expect(await look(HERE, locked)).toBe("none");
    expect(await look(locked, HERE)).toBe("none");
    expect(questions()).toEqual([]);
  });

  it("for more than 25 km, and in sight of the goal", async () => {
    expect(await look(HERE, { ...HERE, latitude: 10.21 })).toBe("none");
    expect(await look(HERE, { ...HERE, latitude: 9.9773 })).toBe("none");
    expect(NearWorker.asked).toEqual([]);
  });

  it("without the map file", async () => {
    server.isDown = true;
    forgetFiles();
    expect(await look(HERE, place("jetty"))).toBe("none");
  });

  it("after 2 seconds, and the worker is stopped", async () => {
    server.wait = 1500;
    const before = performance.now();
    expect(await look(HERE, place("jetty"))).toBe("late");
    const waited = performance.now() - before;
    expect(waited).toBeGreaterThan(1900);
    expect(waited).toBeLessThan(2600);
  });

  it("when nobody waits for it any more", async () => {
    const nobody = new AbortController();
    const search = findWay(HERE, place("jetty"), nobody.signal, start);
    nobody.abort();
    expect(await search).toBe("late");
    expect(questions()).toEqual([]);
  });
});

describe("the band of tiles", () => {
  const start = toUnits(HERE);
  const tilesIn = (goal: Coordinates, width: number) =>
    bandOf(start, toUnits(goal), width);

  it("holds the start, the goal and what is between them, and no more", () => {
    const goal = { latitude: 10.07, longitude: 76.37 };
    const band = tilesIn(goal, 2);
    const names = new Set(band.map((tile) => tile.join()));
    for (let i = 0; i <= 10; i++) {
      const between = toUnits({
        latitude: HERE.latitude + ((goal.latitude - HERE.latitude) * i) / 10,
        longitude:
          HERE.longitude + ((goal.longitude - HERE.longitude) * i) / 10,
      });
      expect(names).toContain(between.map((v) => Math.floor(v / TILE)).join());
    }
    // 12 tiles long and 4 wide, and not the whole square of 13 by 13.
    expect(band.length).toBeGreaterThan(48);
    expect(band.length).toBeLessThan(80);
    expect(tilesIn(goal, 4).length).toBeGreaterThan(1.7 * band.length);
  });

  it("is a disc when both are at the same spot", () => {
    expect(tilesIn(HERE, 2).length).toBeGreaterThan(8);
    expect(tilesIn(HERE, 2).length).toBeLessThan(18);
  });
});
