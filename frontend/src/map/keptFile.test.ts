import { KeptSource } from "@/map/firstTiles";
import { FILE_CACHE, keepFile, keptFile } from "@/map/keptFile";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const URL = "https://tiles.example.com/tiles/world.pmtiles";
let saved: Map<string, Response>;
let load: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  saved = new Map();
  const open = vi.fn(async (_name: string) => ({
    match: async (url: string) => saved.get(url)?.clone(),
    put: async (url: string, file: Response) => void saved.set(url, file),
    delete: async (url: string) => saved.delete(url),
  }));
  vi.stubGlobal("caches", { open });
  load = vi.fn(async () => new Response("PMTiles and then the world"));
  vi.stubGlobal("fetch", load);
});
afterEach(() => vi.unstubAllGlobals());

describe("keepFile", () => {
  it("fetches a file whole, and only once", async () => {
    expect(await keptFile(URL)).toBeNull();
    await keepFile(URL);
    await keepFile(URL);
    expect(caches.open).toHaveBeenCalledWith(FILE_CACHE);
    expect(load).toHaveBeenCalledTimes(1);
    expect(await (await keptFile(URL))?.text()).toBe(
      "PMTiles and then the world",
    );
  });

  it("does not keep the page of the app, or an error, as a map", async () => {
    load.mockResolvedValueOnce(new Response("<!doctype html>"));
    await keepFile(URL);
    load.mockResolvedValueOnce(new Response("PMTiles", { status: 500 }));
    await keepFile(URL);
    expect(await keptFile(URL)).toBeNull();
    await keepFile(URL);
    expect(await keptFile(URL)).not.toBeNull();
  });

  it("is quiet without a network and without a storage", async () => {
    load.mockRejectedValueOnce(new TypeError("Load failed"));
    await expect(keepFile(URL)).resolves.toBeUndefined();
    vi.mocked(caches.open).mockRejectedValue(new Error("Not allowed"));
    await expect(keepFile(URL)).resolves.toBeUndefined();
    expect(await keptFile(URL)).toBeNull();
    vi.unstubAllGlobals();
    expect(await keptFile(URL)).toBeNull();
  });
});

describe("KeptSource", () => {
  it("reads a kept file from the device, also when it was kept later", async () => {
    const source = new KeptSource(URL);
    load.mockResolvedValueOnce(new Response("PMTi", { status: 206 }));
    await source.getBytes(0, 4);
    expect(load).toHaveBeenCalledTimes(1);
    await keepFile(URL);

    load.mockRejectedValue(new TypeError("Load failed"));
    const { data } = await source.getBytes(8, 3);
    expect(new TextDecoder().decode(data)).toBe("and");
    expect(load).toHaveBeenCalledTimes(2);
  });
});
