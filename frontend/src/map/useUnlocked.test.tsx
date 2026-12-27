import { setConfig } from "@/config";
import { cellRect } from "@/map/areas";
import type { LockedLayer } from "@/map/locked/LockedLayer";
import { groundAtom } from "@/map/mapAtom";
import type * as Tiles from "@/map/tiles";
import { groundOf, setUnlocked, type Unlocked } from "@/map/tiles";
import { askAgainIn, useCity, useUnlocked } from "@/map/useUnlocked";
import { db, server } from "@/mocks/server";
import type { AreaRead, Cell } from "@/types/area/area";
import { queryClient } from "@/Utils/request/queryClient";
import { endSession, startSession } from "@/Utils/request/session";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import type { Map as MapLibreMap } from "maplibre-gl";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("maplibre-gl", () => ({ addProtocol: vi.fn() }));
vi.mock("@/map/tiles", async (original) => {
  const tiles = await original<typeof Tiles>();
  return {
    ...tiles,
    groundOf: vi.fn(),
    setUnlocked: vi.fn(tiles.setUnlocked),
  };
});

const store = getDefaultStore();
const HOME = cellRect("10/728/483");
const HOME_FILE = `${window.location.origin}/tiles/areas/10-728-483-20261224.pmtiles`;
const NEXT: Cell = "10/729/483";

const signIn = () =>
  startSession({
    access: `mock-access.${Date.now() + 1e6}.x`,
    refresh: "mock-refresh.x",
  });

/** A map that has loaded, and the mist over it. */
function fakeStage(zoom = 14) {
  const handlers = new Set<(event: object) => void>();
  let loaded = true;
  const setUrl = vi.fn(() => void (loaded = false));
  const map = {
    getStyle: () => ({}),
    getZoom: () => zoom,
    getSource: () => ({ setUrl }),
    isSourceLoaded: () => loaded,
    on: (_name: string, handler: () => void) => handlers.add(handler),
    off: (_name: string, handler: () => void) => handlers.delete(handler),
  } as unknown as MapLibreMap;
  const locked = { setOpen: vi.fn(), setAsked: vi.fn() };
  return {
    stage: { map, locked: locked as unknown as LockedLayer },
    setUrl,
    locked,
    /** Everything that MapLibre was asked for is there. */
    tilesArrive() {
      // MapLibre says first that it knows the source, with the old tiles still in it.
      loaded = true;
      for (const one of [...handlers]) one({ sourceDataType: "metadata" });
      expect(locked.setOpen).not.toHaveBeenCalled();
      for (const one of [...handlers]) one({ sourceDataType: "idle" });
    },
  };
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);
const lastOpen = () => vi.mocked(setUnlocked).mock.lastCall?.[0];
const newArea = (state: AreaRead["state"]): AreaRead => ({
  ...db.state.areas[0]!,
  id: "40000000-0000-4000-8000-000000000002",
  cell: NEXT,
  state,
  file: null,
  modified_date: new Date().toISOString(),
});

let asked: number;
const count = ({ request }: { request: Request }) => {
  if (new URL(request.url).pathname.endsWith("/area/")) asked++;
};
beforeEach(() => {
  asked = 0;
  server.events.on("request:start", count);
});
afterEach(() => {
  server.events.removeListener("request:start", count);
  localStorage.clear();
});

describe("useUnlocked", () => {
  it("shows the detail of what is ready, and clears the mist when it is there", async () => {
    const { stage, locked, setUrl, tilesArrive } = fakeStage();
    signIn();
    renderHook(() => useUnlocked(stage, null), { wrapper });
    await waitFor(() => expect(setUrl).toHaveBeenCalledTimes(2));
    expect(setUrl.mock.calls).toEqual([["blip://blip-world"], ["blip://base"]]);
    expect(lastOpen()).toEqual([{ rect: HOME, url: HOME_FILE }]);
    tilesArrive();
    expect(locked.setOpen).toHaveBeenCalledExactlyOnceWith([HOME]);
    expect(asked).toBe(1);
  });

  it("asks again every 2 seconds, as long as an area is on its way", async () => {
    db.state.areas.push(newArea("waiting"));
    const { stage, locked } = fakeStage();
    signIn();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderHook(() => useUnlocked(stage, null), { wrapper });
    await waitFor(() =>
      expect(locked.setAsked).toHaveBeenLastCalledWith([cellRect(NEXT)]),
    );
    const { length } = vi.mocked(setUnlocked).mock.calls;
    // The first look made it "cutting", and the second one "ready".
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(asked).toBe(2);
    expect(locked.setAsked).toHaveBeenLastCalledWith([cellRect(NEXT)]);
    expect(setUnlocked).toHaveBeenCalledTimes(length); // the ground is the same
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(asked).toBe(3);
    expect(locked.setAsked).toHaveBeenLastCalledWith([]);
    expect(lastOpen()).toHaveLength(2);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(asked).toBe(3);
  });

  it("does not wait for ever for the detail", async () => {
    const { stage, locked } = fakeStage();
    signIn();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderHook(() => useUnlocked(stage, null), { wrapper });
    await waitFor(() => expect(lastOpen()).toHaveLength(1));
    await act(() => vi.advanceTimersByTimeAsync(2500));
    expect(locked.setOpen).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(locked.setOpen).toHaveBeenCalledExactlyOnceWith([HOME]);
  });

  it("leaves a failed area locked, and does not ask again for it", async () => {
    db.state.areas = [newArea("failed")];
    const { stage, locked, setUrl } = fakeStage();
    signIn();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderHook(() => useUnlocked(stage, null), { wrapper });
    await waitFor(() => expect(asked).toBe(1));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(asked).toBe(1);
    expect(locked.setAsked).toHaveBeenLastCalledWith([]);
    expect(setUrl).not.toHaveBeenCalled();
  });

  it("locks everything but the old city file after a sign-out", async () => {
    const { stage } = fakeStage();
    const city = { rect: [1, 2, 3, 4] as const, url: "city" };
    signIn();
    renderHook(() => useUnlocked(stage, city), { wrapper });
    await waitFor(() => expect(lastOpen()).toHaveLength(2));
    act(() => endSession());
    expect(lastOpen()).toEqual([city]);
  });

  it("says when the ground is known, and when it is another one", async () => {
    const seen: number[] = [];
    // What the tiles were cut for when somebody was told.
    const stop = store.sub(groundAtom, () => {
      if (store.get(groundAtom)) seen.push(lastOpen()?.length ?? 0);
    });
    const { stage } = fakeStage();
    signIn();
    const { unmount, rerender } = renderHook(
      ({ city }) => useUnlocked(stage, city),
      { wrapper, initialProps: { city: null as Unlocked | null } },
    );
    expect(store.get(groundAtom)).toBeNull();
    await waitFor(() => expect(seen).toEqual([1]));
    rerender({ city: { rect: [1, 2, 3, 4], url: "city" } });
    expect(seen).toEqual([1, 2]);
    unmount();
    expect(store.get(groundAtom)).toBeNull();
    stop();
  });

  it("does not wait for a server that is out of reach", async () => {
    server.use(http.get("*/area/", () => HttpResponse.error()));
    const { stage } = fakeStage();
    signIn();
    renderHook(() => useUnlocked(stage, null), { wrapper });
    await waitFor(() => expect(store.get(groundAtom)).not.toBeNull());
    expect(setUnlocked).not.toHaveBeenCalled();
  });

  it("does not ask before the sign-in", async () => {
    renderHook(() => useUnlocked(fakeStage().stage, null), { wrapper });
    await act(() => Promise.resolve());
    expect(asked).toBe(0);
  });
});

describe("useCity", () => {
  const city = { rect: [1, 2, 3, 4] as const, url: "x" };

  it("is nothing without the old setting", () => {
    const { result } = renderHook(() => useCity(0));
    expect(result.current).toEqual({ city: null, cityFailed: false });
    expect(groundOf).not.toHaveBeenCalled();
  });

  it("reads the ground, and tries again when it is asked to", async () => {
    setConfig({ api_url: "", tiles_url: "/tiles/town.pmtiles" });
    vi.mocked(groundOf).mockRejectedValueOnce(new TypeError("Load failed"));
    vi.mocked(groundOf).mockResolvedValueOnce(city);
    const { result, rerender } = renderHook(({ attempt }) => useCity(attempt), {
      initialProps: { attempt: 0 },
    });
    await waitFor(() => expect(result.current.cityFailed).toBe(true));
    rerender({ attempt: 1 });
    await waitFor(() =>
      expect(result.current).toEqual({ city, cityFailed: false }),
    );
    expect(groundOf).toHaveBeenCalledWith(
      `${window.location.origin}/tiles/town.pmtiles`,
    );
  });
});

describe("how often the list is asked for", () => {
  const now = Date.parse("2026-12-28T06:20:00Z");
  const area = (state: AreaRead["state"], seconds: number): AreaRead => ({
    ...newArea(state),
    modified_date: new Date(now - seconds * 1000).toISOString(),
  });

  it("not at all when nothing is on its way", () => {
    expect(askAgainIn(undefined, now)).toBe(false);
    expect(askAgainIn([area("ready", 1), area("failed", 1)], now)).toBe(false);
  });

  it("often while one is new, and seldom once all of them take long", () => {
    expect(askAgainIn([area("waiting", 59)], now)).toBe(2000);
    expect(askAgainIn([area("cutting", 61)], now)).toBe(15_000);
    expect(askAgainIn([area("cutting", 900), area("waiting", 5)], now)).toBe(
      2000,
    );
    expect(askAgainIn([area("cutting", 900), area("ready", 5)], now)).toBe(
      15_000,
    );
  });
});
