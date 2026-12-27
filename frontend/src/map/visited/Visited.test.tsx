import { positionAtom } from "@/atoms/position";
import { Toaster } from "@/components/ui/sonner";
import { mapAtom } from "@/map/mapAtom";
import { DiscoveredMark } from "@/map/visited/DiscoveredMark";
import { memory, memoryAtom } from "@/map/visited/memory";
import * as storage from "@/map/visited/storage";
import { Visited } from "@/map/visited/Visited";
import type { Coordinates, PlaceRead } from "@/types/place/place";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import sampleWorld from "@contracts/sample-world.json";
import day from "@design/map-day.json";
import night from "@design/map-night.json";
import { act, render, screen, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import type { Map as MapLibreMap } from "maplibre-gl";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/map/visited/storage", async () => {
  const { fakeDevice } = await import("@/map/visited/fakeDevice");
  const { device, openTab } = fakeDevice();
  return { createStore: openTab, device };
});
const { device } = storage as unknown as {
  device: { saved: ReadonlyMap<string, Uint8Array>; recording: boolean };
};

const store = getDefaultStore();
const places = sampleWorld.places as unknown as PlaceRead[];
const named = (name: string) => places.find((place) => place.name === name)!;
const JETTY = named("Harbour ferry jetty");
const GALLERY = named("Harbour gallery");
const FAR = { latitude: 9.9, longitude: 76.1 };
const NOW = Date.parse("2026-12-28T06:20:00+05:30");

let watchers: Map<number, PositionCallback>;

async function open() {
  const view = render(
    <>
      <Visited />
      <DiscoveredMark place={JETTY} />
      <Toaster />
    </>,
  );
  await waitFor(() => expect(store.get(memoryAtom)).not.toBeNull());
  return view;
}

/** The device says twice where it is, because one position does not count. */
function stand({ latitude, longitude }: Coordinates) {
  vi.setSystemTime(Date.now() + 40_000);
  for (let i = 0; i < 2; i++) {
    vi.setSystemTime(Date.now() + 1000);
    const position = {
      coords: { latitude, longitude, accuracy: 10 },
      timestamp: Date.now(),
    } as GeolocationPosition;
    act(() => watchers.forEach((tell) => tell(position)));
  }
}
const notices = () =>
  [...document.querySelectorAll("[data-title]")].map((n) => n.textContent);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  watchers = new Map();
  let next = 1;
  vi.stubGlobal("navigator", {
    userAgent: "test",
    onLine: true,
    geolocation: {
      watchPosition: (tell: PositionCallback) => {
        watchers.set(next, tell);
        return next++;
      },
      clearWatch: (id: number) => watchers.delete(id),
    },
  });
  queryClient.setQueryData(queries.places().queryKey, places);
  store.set(positionAtom, { ...FAR, accuracy: 10 });
  device.saved = new Map();
  device.recording = true;
});
afterEach(() => {
  act(() => {
    toast.dismiss();
    store.set(positionAtom, null);
    store.set(mapAtom, null);
  });
  vi.unstubAllGlobals();
});

describe("the notice", () => {
  it("comes once, when a place is reached for the first time", async () => {
    await open();
    expect(screen.queryByText("Discovered")).toBeNull();
    stand(FAR);
    expect(notices()).toEqual([]);
    stand(JETTY);
    await waitFor(() =>
      expect(notices()).toEqual(["Discovered: Harbour ferry jetty"]),
    );
    expect(screen.getByText("Discovered")).toBeInTheDocument();
    act(() => void toast.dismiss());
    await waitFor(() => expect(notices()).toEqual([]));
    stand(FAR);
    stand(JETTY);
    expect(toast.getToasts()).toEqual([]);
  });

  it("is one for several places, and names two of them", async () => {
    await open();
    // Another four spots in the same corner of the town.
    const extra = ["Well", "Gate", "Tree", "Wall"].map((name) => ({
      ...GALLERY,
      id: name,
      name,
    }));
    queryClient.setQueryData(queries.places().queryKey, [GALLERY, ...extra]);
    stand(GALLERY);
    await waitFor(() =>
      expect(notices()).toEqual([
        "Discovered: Harbour gallery, Well and 3 more",
      ]),
    );
  });

  it("waits until no other notice is there", async () => {
    await open();
    act(() => void toast("Ferry done", { id: "other", duration: Infinity }));
    await waitFor(() => expect(notices()).toEqual(["Ferry done"]));
    stand(JETTY);
    expect(toast.getToasts()).toHaveLength(1);
    act(() => void toast.dismiss("other"));
    await waitFor(() =>
      expect(notices()).toContain("Discovered: Harbour ferry jetty"),
    );
  });
});

describe("recording", () => {
  it("stops the watch when it is switched off", async () => {
    await open();
    expect(watchers.size).toBe(1);
    act(() =>
      store.set(memoryAtom, (now) => now && { ...now, recording: false }),
    );
    expect(watchers.size).toBe(0);
    stand(JETTY);
    expect(store.get(memoryAtom)!.visited.size).toBe(0);
  });

  it("never asks for the position itself", async () => {
    store.set(positionAtom, null);
    await open();
    expect(watchers.size).toBe(0);
  });

  it("saves when the page is hidden, and at the end", async () => {
    const { unmount } = await open();
    const save = vi.spyOn(memory, "save");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(save).not.toHaveBeenCalled();
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(save).toHaveBeenCalledTimes(1);
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(save).toHaveBeenCalledTimes(2);
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));

    stand(JETTY);
    unmount();
    await waitFor(() => expect(device.saved.size).toBe(1));
    // Nothing is left in the memory for the page after a sign-out.
    expect(store.get(memoryAtom)).toBeNull();
    expect(watchers.size).toBe(0);
  });
});

describe("on the map", () => {
  it("lies under water and streets, changes with the look, and goes at the end", async () => {
    const layers = new Map<string, { id: string; under: string }>();
    const handlers = new Map<string, () => void>();
    let style: unknown = undefined;
    const map = {
      getStyle: () => style,
      getLayer: (id: string) => layers.get(id),
      addLayer: (layer: { id: string }, under: string) =>
        layers.set(layer.id, { id: layer.id, under }),
      removeLayer: (id: string) => layers.delete(id),
      triggerRepaint: () => {},
      on: (name: string, handler: () => void) => handlers.set(name, handler),
      off: (name: string) => handlers.delete(name),
    } as unknown as MapLibreMap;
    store.set(mapAtom, map);
    const { unmount } = await open();
    // The map has no style yet.
    expect(layers.size).toBe(0);
    style = day;
    act(() => handlers.get("style.load")!());
    const both = [
      { id: "blip-visited-land", under: "shore-glow" },
      { id: "blip-visited-water", under: "ferry" },
    ];
    expect([...layers.values()]).toEqual(both);
    style = night;
    act(() => handlers.get("style.load")!());
    expect([...layers.values()]).toEqual(both);
    unmount();
    expect(layers.size).toBe(0);
    expect(handlers.size).toBe(0);
  });
});
