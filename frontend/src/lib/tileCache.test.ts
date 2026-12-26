import { serveTiles } from "@/lib/tileCache";
import { describe, expect, it, vi } from "vitest";

const FILE = "https://tiles.example.com/town.pmtiles";

function fakeCache() {
  const saved = new Map<string, Response>();
  const keyOf = (key: RequestInfo | URL) =>
    key instanceof Request ? key.url : String(key);
  return {
    match: async (key: RequestInfo | URL) => saved.get(keyOf(key))?.clone(),
    put: async (key: RequestInfo | URL, value: Response) =>
      void saved.set(keyOf(key), value),
    keys: async () => [...saved.keys()].map((url) => new Request(url)),
    delete: async (key: RequestInfo | URL) => saved.delete(keyOf(key)),
  } as unknown as Cache;
}
const range = (bytes: string, init?: RequestInit) =>
  new Request(FILE, { headers: { range: `bytes=${bytes}` }, ...init });
const loader = (etag = "1") =>
  vi.fn<typeof fetch>(async (input) => {
    const bytes = (input as Request).headers.get("range");
    return new Response(`tile ${bytes}`, { status: 206, headers: { etag } });
  });

describe("serveTiles", () => {
  it("answers a range from the cache the second time", async () => {
    const cache = fakeCache();
    const load = loader();
    await serveTiles(cache, range("0-9"), load);
    await serveTiles(cache, range("10-19"), load);
    const again = await serveTiles(cache, range("0-9"), load);
    expect(load).toHaveBeenCalledTimes(2);
    expect(again.status).toBe(206);
    expect(again.headers.get("etag")).toBe("1");
    expect(await again.text()).toBe("tile bytes=0-9");
  });

  it("drops the ranges of a file that has changed", async () => {
    const cache = fakeCache();
    const load = loader();
    await serveTiles(cache, range("0-9"), load);
    const newer = loader("2");
    await serveTiles(cache, range("10-19", { cache: "reload" }), newer);
    await serveTiles(cache, range("0-9"), newer);
    expect(newer).toHaveBeenCalledTimes(2);
  });

  it("keeps the ranges of a file that is still the same after a reload", async () => {
    const cache = fakeCache();
    const load = loader();
    await serveTiles(cache, range("0-9"), load);
    await serveTiles(cache, range("10-19", { cache: "reload" }), load);
    await serveTiles(cache, range("0-9"), load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("answers a reload without a network from the cache, and loses nothing", async () => {
    const cache = fakeCache();
    await serveTiles(cache, range("0-9"), loader());
    const offline = vi.fn<typeof fetch>(() =>
      Promise.reject(new TypeError("Load failed")),
    );
    const old = await serveTiles(
      cache,
      range("0-9", { cache: "reload" }),
      offline,
    );
    expect(await old.text()).toBe("tile bytes=0-9");
    expect(await cache.keys()).toHaveLength(1);
    await expect(serveTiles(cache, range("10-19"), offline)).rejects.toThrow(
      "Load failed",
    );
  });

  it("keeps the ranges when the browser's own cache is passed over", async () => {
    // What pmtiles does with every request of Chrome on Windows.
    const cache = fakeCache();
    const load = loader();
    await serveTiles(cache, range("0-9", { cache: "no-store" }), load);
    await serveTiles(cache, range("10-19", { cache: "no-store" }), load);
    await serveTiles(cache, range("0-9", { cache: "no-store" }), load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("keeps nothing but good ranges", async () => {
    const cache = fakeCache();
    const load = vi.fn<typeof fetch>(
      async () => new Response("", { status: 404 }),
    );
    await serveTiles(cache, range("0-9"), load);
    expect((await serveTiles(cache, range("0-9"), load)).status).toBe(404);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
