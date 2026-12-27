import { mapInsetsAtom } from "@/atoms/map";
import { positionAtom, positionStateAtom } from "@/atoms/position";
import { groundAtom, mapAtom } from "@/map/mapAtom";
import { NavLayer } from "@/map/nav/NavLayer";
import { startWatching, stopWatching } from "@/map/nav/watchPosition";
import { wayAtom } from "@/map/route/wayAtom";
import type { WorldMission } from "@/world/types";
import { act, fireEvent, render } from "@testing-library/react";
import type { MultiLineString } from "geojson";
import { getDefaultStore } from "jotai";
import type { Map as MapLibreMap } from "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The fake marker records what the component asked for. Real markers need a
// real map canvas, which jsdom does not have.
const { FakeMarker, markers } = vi.hoisted(() => {
  const markers: FakeMarker[] = [];
  class FakeMarker {
    element: HTMLElement;
    lngLat: [number, number] | null = null;
    map: unknown = null;
    opacity = "1";
    constructor({ element }: { element?: HTMLElement }) {
      this.element = element ?? document.createElement("div");
      markers.push(this);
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
    setOpacity(opacity: string) {
      this.opacity = opacity;
      return this;
    }
    getElement() {
      return this.element;
    }
  }
  return { FakeMarker, markers };
});

vi.mock("maplibre-gl", () => ({ Marker: FakeMarker }));

const findWay = vi.hoisted(() => vi.fn());
vi.mock("@/map/route/findWay", () => ({ findWay }));

const store = getDefaultStore();

/** A map that is not on screen yet until `loadStyle` is called. */
function fakeMap() {
  const container = document.createElement("div");
  Object.defineProperty(container, "clientWidth", { value: 390 });
  Object.defineProperty(container, "clientHeight", { value: 844 });
  let styleReady = false;
  const sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();
  const layers = new Map<string, unknown>();
  const handlers: Array<[string, () => void]> = [];
  return {
    getContainer: () => container,
    getStyle: () =>
      styleReady ? { layers: [{ id: "names", type: "symbol" }] } : undefined,
    isSourceLoaded: () => true,
    moveLayer: vi.fn(),
    setPaintProperty: vi.fn(),
    on: (event: string, handler: () => void) =>
      void handlers.push([event, handler]),
    off: (event: string, handler: () => void) => {
      const at = handlers.findIndex(
        ([name, one]) => name === event && one === handler,
      );
      if (at >= 0) handlers.splice(at, 1);
    },
    fire(event: string) {
      for (const [name, handler] of [...handlers])
        if (name === event) handler();
    },
    getSource: (id: string) => sources.get(id),
    addSource: vi.fn((id: string) => sources.set(id, { setData: vi.fn() })),
    removeSource: vi.fn((id: string) => sources.delete(id)),
    addLayer: vi.fn((spec: { id: string }) => layers.set(spec.id, spec)),
    removeLayer: vi.fn((id: string) => layers.delete(id)),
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
      this.fire("style.load");
    },
    sources,
    layers,
  };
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
  // The phone layout: jsdom's own window is wide enough to dock the panels.
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  map = fakeMap();
  store.set(mapAtom, map as unknown as MapLibreMap);
  store.set(groundAtom, {});
  store.set(positionAtom, null);
  store.set(positionStateAtom, "idle");
  markers.length = 0;
  findWay.mockResolvedValue("none");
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
  setHidden(false);
  vi.restoreAllMocks();
});

function setHidden(hidden: boolean) {
  Object.defineProperty(document, "hidden", {
    value: hidden,
    configurable: true,
  });
}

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

  it("starts a granted watch only once the page is shown", async () => {
    givePermissions("granted");
    setHidden(true);
    render(<NavLayer target={null} />);
    await act(async () => {});
    expect(geolocation.watchPosition).not.toHaveBeenCalled();

    setHidden(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(geolocation.watchPosition).toHaveBeenCalledTimes(1);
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
    setHidden(true);
    render(<NavLayer target={null} />);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(geolocation.clearWatch).toHaveBeenCalledWith(7);

    setHidden(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(geolocation.watchPosition).toHaveBeenCalledTimes(2);
  });

  it("forgets the wish to watch after a refusal", () => {
    startWatching();
    watchCallbacks().failure(denied);
    setHidden(true);
    render(<NavLayer target={null} />);
    setHidden(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(geolocation.watchPosition).toHaveBeenCalledTimes(1);
  });
});

/** Shows the layer, and waits until the search for a way is over. */
async function show(distance: number | null = 700) {
  const view = render(<NavLayer target={mission(distance)} />);
  await act(async () => {});
  return view;
}
/** The lines that a source has been given last. */
const linesOf = (id = "blip-waypoint") =>
  (map.sources.get(id)?.setData.mock.lastCall?.[0] as MultiLineString)
    .coordinates;
const labelOf = () =>
  markers.find(({ element }) => element.classList.contains("wp"));

/** From the user to the mission, around one corner. */
const STREETS = [
  [77.5901, 12.97],
  [77.6, 12.97],
  [77.6, 12.9799],
];

describe("the line, the position dot and the distance", () => {
  beforeEach(() => {
    startWatching();
    watchCallbacks().success(12.97, 77.59);
  });

  it("adds the layers once the style is there, and under the names", async () => {
    await show();
    expect(map.addSource).not.toHaveBeenCalled();

    act(() => map.loadStyle());
    expect([...map.sources.keys()]).toEqual([
      "blip-waypoint",
      "blip-waypoint-dots",
    ]);
    expect([...map.layers.keys()]).toEqual([
      "blip-waypoint-glow",
      "blip-waypoint-dots",
      "blip-waypoint-edge",
      "blip-waypoint-line",
    ]);
    for (const [, before] of map.addLayer.mock.calls as unknown[][])
      expect(before).toBe("names");
  });

  it("is straight without a way, and follows the position", async () => {
    await show();
    act(() => map.loadStyle());
    const added = map.addLayer.mock.calls.length;

    act(() => watchCallbacks().success(12.971, 77.591));

    expect(map.addSource).toHaveBeenCalledTimes(2);
    expect(map.addLayer).toHaveBeenCalledTimes(added);
    expect(linesOf()).toEqual([
      [
        [77.591, 12.971],
        [77.6, 12.98],
      ],
    ]);
    expect(linesOf("blip-waypoint-dots")).toEqual([]);
  });

  it("follows the streets, with dots at both ends, and says how long it is", async () => {
    findWay.mockResolvedValue(STREETS);
    act(() => map.loadStyle());
    await show();

    expect(linesOf()).toEqual([STREETS]);
    expect(linesOf("blip-waypoint-dots")).toEqual([
      [[77.59, 12.97], STREETS[0]],
      [STREETS[2], [77.6, 12.98]],
    ]);
    // Not the 700 m of the straight line.
    expect(labelOf()?.element.textContent).toBe("2.2 km");
  });

  it("looks again when other ground is unlocked", async () => {
    await show();
    expect(findWay).toHaveBeenCalledTimes(1);
    findWay.mockResolvedValue(STREETS);
    await act(async () => store.set(groundAtom, {}));
    expect(findWay).toHaveBeenCalledTimes(2);
    expect(store.get(wayAtom)?.metres).toBeGreaterThan(2000);
  });

  it("draws no straight line while the map does not know its ground", async () => {
    store.set(groundAtom, null);
    act(() => map.loadStyle());
    await show();
    expect(findWay).not.toHaveBeenCalled();
    expect(store.get(wayAtom)).toBeNull();
    await act(async () => store.set(groundAtom, {}));
    expect(findWay).toHaveBeenCalledTimes(1);
    expect(linesOf()).toHaveLength(1);
  });

  it("removes the line when the target becomes null", async () => {
    const { rerender } = await show();
    act(() => map.loadStyle());

    rerender(<NavLayer target={null} />);
    expect(linesOf()).toEqual([]);
    expect(labelOf()?.map).toBeNull();
  });

  it("draws no line without a position", async () => {
    act(() => store.set(positionAtom, null));
    await show();
    act(() => map.loadStyle());
    expect(findWay).not.toHaveBeenCalled();
    expect(map.addSource).toHaveBeenCalledWith(
      "blip-waypoint",
      expect.objectContaining({
        type: "geojson",
        data: { type: "MultiLineString", coordinates: [] },
      }),
    );
  });

  it("removes the layers and the source when it unmounts, and forgets the way", async () => {
    findWay.mockResolvedValue(STREETS);
    const { unmount } = await show();
    act(() => map.loadStyle());
    expect(store.get(wayAtom)).not.toBeNull();

    unmount();
    expect(map.layers.size).toBe(0);
    expect(map.sources.size).toBe(0);
    expect(store.get(wayAtom)).toBeNull();
  });

  it("puts the dot and the distance above the haze, at the right spots", async () => {
    await show();

    const dot = markers.find(({ element }) => element.classList.contains("me"));
    expect(dot?.element.classList.contains("z-2")).toBe(true);
    expect(dot?.map).toBe(map);
    expect(dot?.lngLat).toEqual([77.59, 12.97]);

    const label = labelOf();
    expect(label?.element.classList.contains("z-2")).toBe(true);
    expect(label?.element.textContent).toBe("700 m");
    expect(label?.map).toBe(map);
    const [lng, lat] = label?.lngLat ?? [0, 0];
    expect(lng).toBeCloseTo((77.59 + 77.6) / 2);
    expect(lat).toBeCloseTo((12.97 + 12.98) / 2);
  });
});

describe("a new line", () => {
  /** What the layer shows now: undefined is all of it. */
  const gradient = () =>
    (map.setPaintProperty.mock.calls as unknown[][]).findLast(
      ([id, name]) => id === "blip-waypoint-line" && name === "line-gradient",
    )?.[2];

  beforeEach(() => {
    startWatching();
    watchCallbacks().success(12.97, 77.59);
    act(() => map.loadStyle());
  });

  it("runs from the user to the goal in 600 ms, and the distance comes on the way", async () => {
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) =>
      frames.push(frame),
    );
    vi.spyOn(performance, "now").mockReturnValue(1000);
    const at = (ms: number) =>
      frames.splice(0).forEach((frame) => frame(1000 + ms));
    await show();
    expect(gradient()).toBeDefined();
    expect(labelOf()?.opacity).toBe("0");
    at(60);
    expect(labelOf()?.opacity).toBe("0");
    at(300);
    expect(labelOf()?.opacity).toBe("1");
    at(590);
    expect(gradient()).toBeDefined();
    at(601);
    expect(gradient()).toBeUndefined();
    expect(frames).toEqual([]);

    // Moving along it does not start it again.
    map.setPaintProperty.mockClear();
    act(() => watchCallbacks().success(12.971, 77.591));
    expect(map.setPaintProperty).not.toHaveBeenCalled();
    expect(frames).toEqual([]);
  });

  it("is just there with reduced motion", async () => {
    vi.mocked(window.matchMedia).mockImplementation(
      (media) =>
        ({
          matches: media.includes("reduced-motion"),
          media,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    await show();
    expect(gradient()).toBeUndefined();
    expect(labelOf()?.opacity).toBe("1");
  });
});

describe("the edge arrow", () => {
  beforeEach(() => {
    startWatching();
    watchCallbacks().success(12.97, 77.59);
  });

  it("points at a target out of the bounds, and a tap frames it", () => {
    map.getBounds = () => ({ contains: () => false });
    render(<NavLayer target={mission(700)} />);

    const arrow = map.getContainer().querySelector<HTMLButtonElement>(".edge");
    expect(arrow).not.toBeNull();
    expect(arrow?.getAttribute("aria-label")).toBe("Ferry, 700 m");
    expect(arrow?.querySelector("span")?.textContent).toBe("700 m");

    // The target lies to the north east, so the arrow is on the right edge,
    // a little above the middle, and the icon turns about 44 degrees.
    const [, x, y] =
      arrow?.style.transform.match(/translate\((-?[\d.]+)px, (-?[\d.]+)px\)/) ??
      [];
    expect(Number(x)).toBeCloseTo(266, 0);
    expect(Number(y)).toBeGreaterThan(300);
    expect(Number(y)).toBeLessThan(340);
    const turn = arrow?.querySelector("svg")?.style.transform ?? "";
    const degrees = Number(turn.match(/rotate\((-?[\d.]+)deg\)/)?.[1]);
    expect(degrees).toBeGreaterThan(40);
    expect(degrees).toBeLessThan(48);

    fireEvent.click(arrow as HTMLButtonElement);
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [77.6, 12.98] }),
    );
  });

  it("is not drawn while the target is on the map", () => {
    render(<NavLayer target={mission(700)} />);
    expect(map.getContainer().querySelector(".edge")).toBeNull();
  });

  it("is not drawn where a high sheet leaves no room, and comes back after it", () => {
    map.getBounds = () => ({ contains: () => false });
    const arrow = () => map.getContainer().querySelector(".edge");
    act(() => store.set(mapInsetsAtom, { left: 0, bottom: 710 }));
    render(<NavLayer target={mission(700)} />);
    expect(arrow()).toBeNull();
    act(() => store.set(mapInsetsAtom, { left: 0, bottom: 300 }));
    expect(arrow()).not.toBeNull();
    act(() => store.set(mapInsetsAtom, { left: 0, bottom: 0 }));
  });

  it("is not drawn without a distance", () => {
    map.getBounds = () => ({ contains: () => false });
    render(<NavLayer target={mission(null)} />);
    expect(map.getContainer().querySelector(".edge")).toBeNull();
  });
});
