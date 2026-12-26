import { positionAtom, positionStateAtom } from "@/atoms/position";
import { mapAtom } from "@/map/mapAtom";
import { NavLayer } from "@/map/nav/NavLayer";
import { startWatching, stopWatching } from "@/map/nav/watchPosition";
import type { WorldMission } from "@/world/types";
import { act, render } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import type { Map as MapLibreMap } from "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The fake marker records what the component asked for. Real markers need a
// real map canvas, which jsdom does not have.
vi.mock("maplibre-gl", () => ({
  Marker: class {
    element: HTMLElement;
    lngLat: [number, number] | null = null;
    map: unknown = null;
    constructor({ element }: { element?: HTMLElement }) {
      this.element = element ?? document.createElement("div");
    }
    setLngLat(lngLat: [number, number]) {
      this.lngLat = lngLat;
      return this;
    }
    addTo(map: unknown) {
      this.map = map;
      return this;
    }
    remove() {
      this.map = null;
      return this;
    }
    getElement() {
      return this.element;
    }
  },
}));

const store = getDefaultStore();

/** A map that is not on screen yet until `loadStyle` is called. */
function fakeMap() {
  const container = document.createElement("div");
  Object.defineProperty(container, "clientWidth", { value: 390 });
  Object.defineProperty(container, "clientHeight", { value: 844 });
  let styleReady = false;
  const sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();
  const layers = new Map<string, unknown>();
  const onceHandlers: Array<() => void> = [];
  const map = {
    getContainer: () => container,
    getStyle: () => (styleReady ? {} : undefined),
    once: (_event: string, handler: () => void) => onceHandlers.push(handler),
    on: vi.fn(),
    off: vi.fn(),
    getSource: (id: string) => sources.get(id),
    addSource: vi.fn((id: string) => sources.set(id, { setData: vi.fn() })),
    addLayer: vi.fn((spec: { id: string }) => layers.set(spec.id, spec)),
    getLayer: (id: string) => layers.get(id),
    getCenter: () => ({ lat: 12.97, lng: 77.59 }),
    getBearing: () => 0,
    getBounds: () => ({ contains: () => true }),
    project: () => ({ x: 200, y: 400 }),
    easeTo: vi.fn(),
    setPitch: vi.fn(),
    getZoom: () => 16,
    /** The style arrives, and MapLibre runs what was waiting for it. */
    loadStyle() {
      styleReady = true;
      for (const handler of onceHandlers.splice(0)) handler();
    },
    sources,
    layers,
  };
  return map;
}

type FakeMap = ReturnType<typeof fakeMap>;

const geolocation = {
  watchPosition: vi.fn((..._args: unknown[]) => 7),
  clearWatch: vi.fn(),
  getCurrentPosition: vi.fn(),
};

const denied = { code: 1, PERMISSION_DENIED: 1, message: "" };
const unavailable = { code: 2, PERMISSION_DENIED: 1, message: "" };

/** The callbacks that the last `watchPosition` was given. */
function watchCallbacks() {
  const [success, failure] = geolocation.watchPosition.mock.calls.at(
    -1,
  ) as unknown as [(position: unknown) => void, (error: unknown) => void];
  return {
    success: (latitude: number, longitude: number, accuracy = 12) =>
      success({ coords: { latitude, longitude, accuracy } }),
    failure,
  };
}

const place = (latitude: number, longitude: number) =>
  ({ id: "p1", name: "Ferry", latitude, longitude }) as never;

const mission = (
  distance: number | null,
  where: { latitude: number; longitude: number } | null = {
    latitude: 12.98,
    longitude: 77.6,
  },
) =>
  ({
    id: "m1",
    title: "Ferry",
    place_read: where && place(where.latitude, where.longitude),
    distance_m: distance,
  }) as unknown as WorldMission;

let map: FakeMap;

beforeEach(() => {
  map = fakeMap();
  store.set(mapAtom, map as unknown as MapLibreMap);
  store.set(positionAtom, null);
  store.set(positionStateAtom, "idle");
  geolocation.watchPosition.mockClear();
  geolocation.clearWatch.mockClear();
  Object.defineProperty(navigator, "geolocation", {
    value: geolocation,
    configurable: true,
  });
});

afterEach(() => {
  stopWatching();
  store.set(mapAtom, null);
  Reflect.deleteProperty(navigator, "permissions");
  vi.restoreAllMocks();
});

function givePermissions(state: "granted" | "prompt") {
  Object.defineProperty(navigator, "permissions", {
    value: { query: vi.fn(async () => ({ state })) },
    configurable: true,
  });
  return navigator.permissions.query as unknown as ReturnType<typeof vi.fn>;
}

describe("watching the position", () => {
  it("asks for no permission on mount", async () => {
    const query = givePermissions("prompt");
    render(<NavLayer target={null} />);
    await act(async () => {});
    expect(query).toHaveBeenCalledWith({ name: "geolocation" });
    expect(geolocation.watchPosition).not.toHaveBeenCalled();
    expect(store.get(positionStateAtom)).toBe("idle");
  });

  it("watches on mount when permission was granted", async () => {
    givePermissions("granted");
    render(<NavLayer target={null} />);
    await act(async () => {});
    expect(geolocation.watchPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      { enableHighAccuracy: true, maximumAge: 5000 },
    );
    expect(store.get(positionStateAtom)).toBe("waiting");
  });

  it("goes through waiting, found, denied and unavailable", () => {
    startWatching();
    expect(store.get(positionStateAtom)).toBe("waiting");

    watchCallbacks().success(12.9716, 77.5946, 8);
    expect(store.get(positionStateAtom)).toBe("found");
    expect(store.get(positionAtom)).toEqual({
      latitude: 12.9716,
      longitude: 77.5946,
      accuracy: 8,
    });

    watchCallbacks().failure(unavailable);
    expect(store.get(positionStateAtom)).toBe("unavailable");
    expect(store.get(positionAtom)?.latitude).toBe(12.9716);

    stopWatching();
    startWatching();
    watchCallbacks().failure(denied);
    expect(store.get(positionStateAtom)).toBe("denied");
  });

  it("does not start a second watch while one runs", () => {
    startWatching();
    startWatching();
    expect(geolocation.watchPosition).toHaveBeenCalledTimes(1);
  });

  it("pauses while hidden and starts again when shown", () => {
    startWatching();
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    render(<NavLayer target={null} />);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(geolocation.clearWatch).toHaveBeenCalledWith(7);

    Object.defineProperty(document, "hidden", {
      value: false,
      configurable: true,
    });
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(geolocation.watchPosition).toHaveBeenCalledTimes(2);
  });
});

describe("the waypoint and the position dot", () => {
  it("adds both layers once the style is there, and not before", () => {
    startWatching();
    watchCallbacks().success(12.97, 77.59);
    render(<NavLayer target={mission(700)} />);
    expect(map.addSource).not.toHaveBeenCalled();

    act(() => map.loadStyle());
    expect(map.addSource).toHaveBeenCalledTimes(1);
    expect([...map.layers.keys()]).toEqual([
      "blip-waypoint-edge",
      "blip-waypoint-line",
    ]);
  });

  it("updates the data as the position moves, and adds nothing twice", () => {
    startWatching();
    watchCallbacks().success(12.97, 77.59);
    const { rerender } = render(<NavLayer target={mission(700)} />);
    act(() => map.loadStyle());

    watchCallbacks().success(12.971, 77.591);
    rerender(<NavLayer target={mission(650)} />);

    expect(map.addSource).toHaveBeenCalledTimes(1);
    expect(map.addLayer).toHaveBeenCalledTimes(2);
    const source = map.sources.get("blip-waypoint");
    expect(source?.setData).toHaveBeenLastCalledWith(
      expect.objectContaining({
        geometry: {
          type: "LineString",
          coordinates: [
            [77.591, 12.971],
            [77.6, 12.98],
          ],
        },
      }),
    );
  });

  it("removes the line when the target becomes null", () => {
    startWatching();
    watchCallbacks().success(12.97, 77.59);
    const { rerender } = render(<NavLayer target={mission(700)} />);
    act(() => map.loadStyle());

    rerender(<NavLayer target={null} />);
    expect(map.sources.get("blip-waypoint")?.setData).toHaveBeenLastCalledWith({
      type: "FeatureCollection",
      features: [],
    });
  });

  it("draws no line without a position", () => {
    render(<NavLayer target={mission(700)} />);
    act(() => map.loadStyle());
    expect(map.addSource).toHaveBeenCalledWith("blip-waypoint", {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
    });
  });
});
