import { KeptSource } from "@/map/firstTiles";
import { FILE_CACHE, keepFile, keptFile, keptPart } from "@/map/keptFile";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const URL = "https://tiles.example.com/tiles/world.pmtiles";
/** The header of a map file, which says how long it is, and then its tiles. */
function mapFile(tiles: string, length = tiles.length) {
  const file = new Uint8Array(127 + tiles.length);
  file.set(new TextEncoder().encode("PMTiles"));
  file.set(new TextEncoder().encode(tiles), 127);
  const header = new DataView(file.buffer);
  header.setBigUint64(56, 127n, true);
  header.setBigUint64(64, BigInt(length), true);
  return file;
}
const tilesOf = async (file: Blob | null) => file?.slice(127).text();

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
  load = vi.fn(async () => new Response(mapFile("the whole world")));
  vi.stubGlobal("fetch", load);
});
afterEach(() => vi.unstubAllGlobals());

describe("keepFile", () => {
  it("fetches a file whole, and only once", async () => {
    expect(await keptFile(URL)).toBeNull();
    expect(await keepFile(URL)).toBe(true);
    expect(await keepFile(URL)).toBe(true);
    expect(caches.open).toHaveBeenCalledWith(FILE_CACHE);
    expect(load).toHaveBeenCalledTimes(1);
    expect(await tilesOf(await keptFile(URL))).toBe("the whole world");
  });

  it("does not keep the page of the app, or an error, as a map", async () => {
    const page = `<!doctype html>${" ".repeat(200)}`;
    load.mockResolvedValueOnce(new Response(page));
    expect(await keepFile(URL)).toBe(false);
    load.mockResolvedValueOnce(new Response(mapFile("a"), { status: 500 }));
    expect(await keepFile(URL)).toBe(false);
    expect(await keptFile(URL)).toBeNull();
    expect(await keepFile(URL)).toBe(true);
    expect(await keptFile(URL)).not.toBeNull();
  });

  it("does not keep a file that ends too early", async () => {
    load.mockResolvedValueOnce(new Response(mapFile("the who", 15)));
    expect(await keepFile(URL)).toBe(false);
    expect(await keptFile(URL)).toBeNull();
  });

  it("is quiet without a network and without a storage", async () => {
    load.mockRejectedValueOnce(new TypeError("Load failed"));
    await expect(keepFile(URL)).resolves.toBe(false);
    vi.mocked(caches.open).mockRejectedValue(new Error("Not allowed"));
    await expect(keepFile(URL)).resolves.toBe(false);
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
    const { data } = await source.getBytes(127 + 4, 5);
    expect(new TextDecoder().decode(data)).toBe("whole");
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe("keptPart", () => {
  const ask = (range?: string) =>
    keptPart(new Request(URL, { headers: range ? { range } : {} }));

  it("cuts what is asked for out of the kept file", async () => {
    expect(await ask("bytes=0-6")).toBeNull();
    await keepFile(URL);
    const part = await ask("bytes=127-129");
    expect(part?.status).toBe(206);
    expect(part?.headers.get("Content-Range")).toBe("bytes 127-129/142");
    expect(await part?.text()).toBe("the");
    // To the end, also when more is asked for than there is.
    expect(await (await ask("bytes=137-"))?.text()).toBe("world");
    expect(await (await ask("bytes=137-9999"))?.text()).toBe("world");
    expect((await ask("bytes=142-150"))?.status).toBe(416);
    expect(await ask()).toBeNull();
  });
});
