import { cellAt, cellRect, GRID, type Rect } from "@/map/areas";
import {
  detailTile,
  forgetFiles,
  groundOf,
  serveMap,
  setUnlocked,
  setWorld,
  worldTile,
} from "@/map/tiles";
import { readTile, type VectorTile } from "@/map/vectorTile";
import { addProtocol } from "maplibre-gl";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("maplibre-gl", () => ({ addProtocol: vi.fn() }));

const FIXTURES = join(import.meta.dirname, "../../tests/fixtures");
const WEST = "10/542/361";
const EAST = "10/543/361";
const fileOf = (cell: string) =>
  `areas/${cell.replaceAll("/", "-")}-20261224.pmtiles`;
const area = (cell: string) => ({
  rect: cellRect(cell as never),
  url: fileOf(cell),
});

// The files of the browser tests, without a server.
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
      const path = join(FIXTURES, this.url);
      if (!existsSync(path)) throw new Error("Bad response code: 404");
      const bytes = readFileSync(path).subarray(offset, offset + length);
      return { data: new Uint8Array(bytes).buffer };
    }
  },
}));

beforeEach(() => {
  forgetFiles();
  setUnlocked([]);
  setWorld("world.pmtiles");
});

/** The tile of a spot, and where in the tile it is. */
function tileAt(latitude: number, longitude: number, z: number) {
  const n = 2 ** z;
  const x = ((longitude + 180) / 360) * n;
  const y =
    ((1 - Math.asinh(Math.tan((latitude * Math.PI) / 180)) / Math.PI) / 2) * n;
  return [z, Math.floor(x), Math.floor(y)] as const;
}
const featuresOf = (tile: VectorTile, name: string) =>
  tile.find((layer) => new TextDecoder().decode(layer.name) === name)
    ?.features ?? [];

/** Where the names of a tile are, on the grid. */
async function names(
  get: typeof worldTile,
  at: readonly [number, number, number],
) {
  const size = GRID / 2 ** at[0];
  return featuresOf(readTile(await get(...at)), "places")
    .flatMap(({ parts }) => parts)
    .filter((spot) => spot.every((v) => v >= 0 && v < 4096))
    .map(([x, y]) => [(at[1] + x! / 4096) * size, (at[2] + y! / 4096) * size]);
}
const isIn = ([left, top, right, bottom]: Rect) => {
  return ([x, y]: number[]) =>
    x! >= left && x! < right && y! >= top && y! < bottom;
};

describe("the world", () => {
  it.each([
    ["the Alps", 46.62, 10.6],
    ["a port in Spain", 41.35, 2.16],
    ["an ocean", 0.5, -150],
    ["the far north", 80, 25],
    ["the far south", -84, 25],
    ["the date line", -17, 179.99],
  ])("has ground at every zoom: %s", async (_name, latitude, longitude) => {
    for (const z of [0, 1, 2, 3, 6, 10, 15]) {
      const tile = readTile(await worldTile(...tileAt(latitude, longitude, z)));
      const ground = ["earth", "water"].flatMap((name) =>
        featuresOf(tile, name),
      );
      expect(ground.length, `zoom ${z}`).toBeGreaterThan(0);
    }
  });

  it("says when its file cannot be read", async () => {
    setWorld("nowhere.pmtiles");
    await expect(worldTile(0, 0, 0)).rejects.toThrow("404");
  });
});

describe("the detail", () => {
  it("is empty where the ground is locked, and no error", async () => {
    expect((await detailTile(10, 542, 361)).byteLength).toBe(0);
    setUnlocked([area(WEST)]);
    expect((await detailTile(10, 542, 361)).byteLength).toBeGreaterThan(0);
    expect((await detailTile(10, 543, 361)).byteLength).toBe(0);
    expect((await detailTile(6, 0, 0)).byteLength).toBe(0);
  });

  it("goes on past the last zoom of its file", async () => {
    setUnlocked([area(WEST)]);
    for (const z of [11, 12, 15]) {
      const tile = await detailTile(...tileAt(46.7, 10.7, z));
      expect(featuresOf(readTile(tile), "earth").length).toBeGreaterThan(0);
    }
  });

  it("ends at the edge of what is unlocked, below the zoom of an area", async () => {
    const at = [6, 33, 22] as const;
    setUnlocked([area(WEST)]);
    const one = readTile(await detailTile(...at));
    // Cell 542 lies from 14/16 to 15/16 of this tile, or 3584 to 3840.
    for (const { features } of one)
      for (const { box } of features) {
        expect(box[0]).toBeGreaterThanOrEqual(3584);
        expect(box[2]).toBeLessThanOrEqual(3840);
      }
    setUnlocked([area(WEST), area(EAST)]);
    const two = readTile(await detailTile(...at));
    const right = Math.max(
      ...featuresOf(two, "earth").map(({ box }) => box[2]),
    );
    expect(right).toBeGreaterThan(4090);
  });

  it("comes from the city file of an old installation, on the ground of its header", async () => {
    const city = await groundOf("map.pmtiles");
    const [left, top, right, bottom] = city.rect;
    expect([left, right].map(Math.floor)).toEqual([728, 728]);
    expect([top, bottom].map(Math.floor)).toEqual([483, 483]);
    setUnlocked([city]);
    const middle = readTile(await detailTile(...tileAt(9.9725, 76.265, 14)));
    expect(featuresOf(middle, "roads").length).toBeGreaterThan(0);
    await expect(groundOf("nowhere.pmtiles")).rejects.toThrow("404");
  });

  it("comes from the next file with the same ground when one can't be read", async () => {
    const city = await groundOf("map.pmtiles");
    const lost = { rect: cellRect("10/728/483"), url: "areas/lost.pmtiles" };
    const at = tileAt(9.9725, 76.265, 14);
    setUnlocked([lost, city]);
    const tile = readTile(await detailTile(...at));
    expect(featuresOf(tile, "roads").length).toBeGreaterThan(0);
    // With no other file, MapLibre is told, and asks again later.
    setUnlocked([lost]);
    await expect(detailTile(...at)).rejects.toThrow("404");
    // One that nobody waits for any more is not asked for elsewhere.
    setUnlocked([lost, city]);
    await expect(detailTile(...at, AbortSignal.abort())).rejects.toThrow();
  });
});

describe("names", () => {
  it.each([
    [6, 0], // too far away for the names of this valley
    [7, 1],
    [8, 1],
    [9, 1],
  ])("never stand twice at zoom %s", async (z, least) => {
    const { rect } = area(WEST);
    const at = tileAt(46.7, 10.7, z);
    const before = await names(worldTile, at);
    setUnlocked([area(WEST)]);
    const world = await names(worldTile, at);
    const detail = await names(detailTile, at);
    expect(world).toEqual(before.filter((spot) => !isIn(rect)(spot)));
    expect(detail.length).toBeGreaterThanOrEqual(least);
    expect(detail.every(isIn(rect))).toBe(true);
  });

  it("all come from the world below zoom 6", async () => {
    const at = tileAt(46.7, 10.7, 2);
    const before = await names(worldTile, at);
    setUnlocked([{ rect: [0, 0, GRID, GRID], url: fileOf(WEST) }]);
    expect(await names(worldTile, at)).toEqual(before);
    expect(before.length).toBeGreaterThan(10);
    // And one zoom further in, none does.
    expect(await names(worldTile, tileAt(46.7, 10.7, 6))).toEqual([]);
  });
});

describe("serveMap", () => {
  it("tells MapLibre what there is, and stops when there is no world", async () => {
    serveMap();
    const [name, answer] = vi.mocked(addProtocol).mock.lastCall!;
    expect(name).toBe("blip");
    const ask = (url: string) => answer({ url }, new AbortController());
    await expect(ask("blip://blip-world")).resolves.toEqual({
      data: {
        tiles: ["blip://blip-world/{z}/{x}/{y}"],
        minzoom: 0,
        maxzoom: 15,
      },
    });
    await expect(ask("blip://base")).resolves.toMatchObject({
      data: { minzoom: 6 },
    });
    const { data } = await ask("blip://base/9/1/1");
    expect(data).toEqual(new ArrayBuffer(0));
    setWorld("nowhere.pmtiles");
    await expect(ask("blip://blip-world")).rejects.toThrow("404");
    await expect(ask("blip://base")).resolves.toBeDefined();
  });
});

it("the fixtures are the areas that they are named after", () => {
  expect(cellAt({ latitude: 46.7, longitude: 10.7 })).toBe(WEST);
  expect(cellAt({ latitude: 46.7, longitude: 11 })).toBe(EAST);
});
