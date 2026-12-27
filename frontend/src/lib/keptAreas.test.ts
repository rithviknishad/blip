import { TILE_CACHE } from "@/lib/caches";
import {
  cellOfFile,
  dropArea,
  filesHere,
  hasRoom,
  keepAreas,
  note,
  readNotes,
} from "@/lib/keptAreas";
import { FILE_CACHE } from "@/map/keptFile";
import type { AreaRead, Cell } from "@/types/area/area";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const FOLDER = `${window.location.origin}/tiles/`;

/** The Cache API, in memory: the name of each cache, and what is in it. */
let stored: Map<string, Map<string, Response>>;
let persist: ReturnType<typeof vi.fn>;
let estimate: { quota?: number; usage?: number };
/** Files that the server does not give. */
let broken: string[];

const keyOf = (key: string | Request) =>
  typeof key === "string" ? key : key.url;

beforeEach(() => {
  stored = new Map();
  estimate = {};
  broken = [];
  persist = vi.fn(async () => true);
  vi.stubGlobal("caches", {
    open: async (name: string) => {
      const cache = stored.get(name) ?? new Map<string, Response>();
      stored.set(name, cache);
      return {
        match: async (key: string) => cache.get(keyOf(key))?.clone(),
        put: async (key: string, file: Response) => void cache.set(key, file),
        delete: async (key: string | Request) => cache.delete(keyOf(key)),
        keys: async () => [...cache.keys()].map((url) => ({ url })),
      };
    },
  });
  Object.defineProperty(navigator, "storage", {
    configurable: true,
    value: { persist, estimate: async () => estimate },
  });
  vi.stubGlobal("fetch", async (url: string) => {
    if (broken.some((name) => url.includes(name)))
      throw new TypeError("Load failed");
    const file = new Uint8Array(128);
    file.set(new TextEncoder().encode("PMTiles"));
    new DataView(file.buffer).setBigUint64(56, 127n, true);
    new DataView(file.buffer).setBigUint64(64, 1n, true);
    return new Response(file);
  });
});
afterEach(() => vi.unstubAllGlobals());

const area = (cell: Cell, bytes = 1000) =>
  ({
    cell,
    bytes,
    file: `areas/${cell.replaceAll("/", "-")}-20261224.pmtiles`,
  }) as AreaRead;
const [A, B] = [area("10/1/2"), area("10/1/3")];
const urls = (cache: string) => [...(stored.get(cache)?.keys() ?? [])];

describe("keepAreas", () => {
  it("fetches each whole, and remembers that it was here", async () => {
    expect(await keepAreas([A, B])).toBe("kept");
    expect(await filesHere()).toEqual(new Set([A.file, B.file]));
    expect(readNotes()).toEqual({ "10/1/2": "kept", "10/1/3": "kept" });
  });

  it("asks the browser to spare them, once, after the first one", async () => {
    broken = ["10-1-2"];
    expect(await keepAreas([A])).toBe("failed");
    expect(persist).not.toHaveBeenCalled();
    broken = ["10-1-3"];
    // The first is here, although the second is not.
    expect(await keepAreas([A, B])).toBe("failed");
    expect(persist).toHaveBeenCalledTimes(1);
    broken = [];
    expect(await keepAreas([B])).toBe("kept");
    expect(persist).toHaveBeenCalledTimes(1);
    expect(readNotes()).toEqual({ "10/1/2": "kept", "10/1/3": "kept" });
  });

  it("fetches nothing when there is no room", async () => {
    estimate = { quota: 10_000, usage: 9_000 };
    expect(await keepAreas([A])).toBe("no_room");
    expect(urls(FILE_CACHE)).toEqual([]);
    expect(readNotes()).toEqual({});
    estimate = { quota: 10_000, usage: 8_000 };
    expect(await keepAreas([A])).toBe("kept");
  });

  it("does not keep the pieces of a file that is here whole", async () => {
    const pieces = await caches.open(TILE_CACHE);
    await pieces.put(
      `${FOLDER}${A.file}?blip-range=bytes%3D0-9`,
      new Response(),
    );
    await pieces.put(
      `${FOLDER}${B.file}?blip-range=bytes%3D0-9`,
      new Response(),
    );
    await keepAreas([A]);
    expect(urls(TILE_CACHE)).toEqual([
      `${FOLDER}${B.file}?blip-range=bytes%3D0-9`,
    ]);
    await dropArea(B.file!);
    expect(urls(TILE_CACHE)).toEqual([]);
  });
});

it("trusts a browser that does not say how much room there is", async () => {
  expect(await hasRoom(1e12)).toBe(true);
  Object.defineProperty(navigator, "storage", {
    configurable: true,
    value: undefined,
  });
  expect(await hasRoom(1e12)).toBe(true);
});

it("counts areas only, not the world", async () => {
  const files = await caches.open(FILE_CACHE);
  await files.put(`${FOLDER}world.pmtiles`, new Response());
  await files.put(`${FOLDER}${A.file}`, new Response());
  expect(await filesHere()).toEqual(new Set([A.file]));
  await dropArea(A.file!);
  expect(urls(FILE_CACHE)).toEqual([`${FOLDER}world.pmtiles`]);
});

it("knows that nothing can be kept without a storage", async () => {
  vi.unstubAllGlobals();
  expect(await filesHere()).toBeNull();
  await expect(dropArea(A.file!)).resolves.toBeUndefined();
});

it("reads the cell out of the name of a file", () => {
  expect(cellOfFile("areas/10-518-352-20261224.pmtiles")).toBe("10/518/352");
  expect(cellOfFile("world.pmtiles")).toBeUndefined();
});

it("forgets a note, and lives with one that is broken", () => {
  note(["10/1/2"], "asked");
  note(["10/1/2"]);
  expect(readNotes()).toEqual({});
  localStorage.setItem("blip.kept-areas", "{");
  expect(readNotes()).toEqual({});
});
