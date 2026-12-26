import { KeptSource } from "@/map/firstTiles";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const URL = "https://tiles.example.com/city.pmtiles";
let worker: EventTarget & { controller: object | null };
let asked: string[];

beforeEach(() => {
  worker = Object.assign(new EventTarget(), { controller: null });
  vi.stubGlobal("navigator", { userAgent: "test", serviceWorker: worker });
  asked = [];
  vi.stubGlobal("fetch", (_url: string, { headers }: RequestInit) => {
    asked.push(new Headers(headers).get("range") ?? "");
    return Promise.resolve(new Response(new ArrayBuffer(4), { status: 206 }));
  });
});
afterEach(() => vi.unstubAllGlobals());

const takeOver = () => {
  worker.controller = {};
  worker.dispatchEvent(new Event("controllerchange"));
};

describe("KeptSource", () => {
  it("asks once more for what came before the worker, and only for that", async () => {
    const source = new KeptSource(URL);
    await source.getBytes(0, 4);
    await source.getBytes(100, 4);
    expect(asked).toEqual(["bytes=0-3", "bytes=100-103"]);

    takeOver();
    expect(asked.slice(2)).toEqual(["bytes=0-3", "bytes=100-103"]);
    await source.getBytes(200, 4);
    expect(asked.slice(4)).toEqual(["bytes=200-203"]);
  });

  it("asks again for a piece that was on its way when the worker took over", async () => {
    const source = new KeptSource(URL);
    const piece = source.getBytes(0, 4);
    takeOver();
    await piece;
    expect(asked).toEqual(["bytes=0-3", "bytes=0-3"]);
  });

  it("uses the cache again after a file that has changed", async () => {
    const modes: (string | undefined)[] = [];
    let etag = "1";
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      modes.push(init.cache);
      return Promise.resolve(
        new Response(new ArrayBuffer(4), { status: 206, headers: { etag } }),
      );
    });
    worker.controller = {};
    const source = new KeptSource(URL);
    await source.getBytes(0, 4, undefined, "1");
    etag = "2";
    await expect(source.getBytes(4, 4, undefined, "1")).rejects.toThrow();
    await source.getBytes(0, 4, undefined, "2");
    await source.getBytes(8, 4, undefined, "2");
    expect(modes).toEqual([undefined, undefined, "reload", undefined]);
  });

  it("asks once when the worker was there from the start", async () => {
    worker.controller = {};
    await new KeptSource(URL).getBytes(0, 4);
    expect(asked).toEqual(["bytes=0-3"]);
  });
});
