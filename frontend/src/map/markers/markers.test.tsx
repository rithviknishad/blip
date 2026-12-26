import { showOnMapAtom } from "@/atoms/hud";
import { mapInsetsAtom } from "@/atoms/map";
import type { MissionStatus } from "@/engine/types";
import { mapAtom } from "@/map/mapAtom";
import { MissionMarkers } from "@/map/markers/MissionMarkers";
import type { PlaceRead } from "@/types/place/place";
import type { WorldMission } from "@/world/types";
import sampleWorld from "@contracts/sample-world.json";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import type { Map as MapLibreMap } from "maplibre-gl";
import { afterEach, describe, expect, it, vi } from "vitest";

// Records each marker, so that tests can read its offset.
const fake = vi.hoisted(() => ({
  markers: [] as { element: HTMLElement; offset: number[] }[],
}));

// A marker that only puts its element into the page, as MapLibre would.
vi.mock("maplibre-gl", () => {
  class FakeMarker {
    element: HTMLElement;
    offset: number[];
    constructor(options: { element: HTMLElement; offset: number[] }) {
      this.element = options.element;
      this.offset = options.offset;
      fake.markers.push(this);
    }
    setLngLat() {
      return this;
    }
    setOffset(offset: number[]) {
      this.offset = offset;
      return this;
    }
    addTo() {
      document.body.append(this.element);
      return this;
    }
    remove() {
      this.element.remove();
      return this;
    }
  }
  return { Marker: FakeMarker };
});

// jsdom reports WebKit animation names, so React listens for
// "webkitAnimationEnd" rather than "animationend". Browsers send both.
function animationEnd(element: Element, animationName: string) {
  const event = new Event("webkitAnimationEnd", { bubbles: true });
  Object.assign(event, { animationName });
  act(() => {
    element.dispatchEvent(event);
  });
}

afterEach(() => {
  cleanup();
  fake.markers.length = 0;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const place = (key: string) => {
  const found = sampleWorld.places.find((item) => item.key === key);
  return found ? ({ ...found } as unknown as PlaceRead) : null;
};

/** The sample missions, each with the status given. */
function sampleMissions(status: MissionStatus): WorldMission[] {
  return sampleWorld.missions.map(
    (item) =>
      ({
        ...item,
        place: item.place ? (place(item.place)?.id ?? null) : null,
        derived: {
          status,
          reason: null,
          occurrence_date: null,
          starts_at: null,
          ends_at: null,
          unlocks_at: null,
          waiting_for: [],
        },
        place_read: item.place ? place(item.place) : null,
        distance_m: null,
      }) as unknown as WorldMission,
  );
}

/** Copies of a mission that all stand at the same sample place. */
function atOnePlace(missions: WorldMission[], placeKey: string) {
  const target = place(placeKey);
  return missions.map((mission) => ({
    ...mission,
    place: target?.id ?? null,
    place_read: target,
  })) as WorldMission[];
}

/** A fake map that records the calls the markers make to it. */
function fakeMap() {
  const listeners = new Map<string, (() => void)[]>();
  return {
    easeTo: vi.fn(),
    fitBounds: vi.fn(),
    setPadding: vi.fn(),
    cameraForBounds: vi.fn((): unknown => ({ center: [0, 0], zoom: 15 })),
    getZoom: () => 15,
    on: (type: string, fn: () => void) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    off: (type: string, fn: () => void) => {
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((item) => item !== fn),
      );
    },
    /** Acts as the user dragging the map. */
    drag: () => (listeners.get("dragstart") ?? []).forEach((fn) => fn()),
  };
}

type Props = {
  missions: WorldMission[];
  selectedId: string | null;
  onSelect: (id: string) => void;
};

function setup(initial: Props) {
  const map = fakeMap();
  const store = createStore();
  store.set(mapAtom, map as unknown as MapLibreMap);
  const ui = (props: Props) => (
    <Provider store={store}>
      <MissionMarkers {...props} />
    </Provider>
  );
  const view = render(ui(initial));
  return {
    store,
    map,
    rerender: (props: Partial<Props>) =>
      view.rerender(ui({ ...initial, ...props, ...lastProps(props) })),
    unmount: view.unmount,
  };
  function lastProps(props: Partial<Props>) {
    return props;
  }
}

const buttons = () => [
  ...document.querySelectorAll<HTMLButtonElement>(".mk-wrap"),
];

describe("MissionMarkers", () => {
  it("draws every sample mission that has a place", () => {
    setup({
      missions: sampleMissions("available"),
      selectedId: null,
      onSelect: vi.fn(),
    });
    const withPlace = sampleWorld.missions.filter((item) => item.place);
    expect(buttons()).toHaveLength(withPlace.length);
  });

  it("hides every marker from screen readers", () => {
    setup({
      missions: sampleMissions("available"),
      selectedId: null,
      onSelect: vi.fn(),
    });
    for (const button of buttons()) {
      expect(button.parentElement?.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("calls onSelect with the mission that was tapped", () => {
    const missions = sampleMissions("available").filter((m) => m.place_read);
    const onSelect = vi.fn();
    setup({ missions, selectedId: null, onSelect });
    // With one status and no selection, the markers keep the sample order.
    fireEvent.click(buttons()[1]);
    expect(onSelect).toHaveBeenCalledWith(missions[1].id);
  });

  it("gives an offset to missions at one place, side by side", () => {
    const missions = atOnePlace(
      sampleMissions("available").slice(0, 3),
      "jetty",
    );
    setup({ missions, selectedId: null, onSelect: vi.fn() });
    const offsets = fake.markers
      .map(({ offset }) => offset[0])
      .sort((a, b) => a - b);
    expect(offsets).toEqual([-34, 0, 34]);
  });

  it("stacks the selected marker above the others at one place", () => {
    const missions = atOnePlace(
      sampleMissions("available").slice(0, 3),
      "jetty",
    );
    const { rerender } = setup({
      missions,
      selectedId: null,
      onSelect: vi.fn(),
    });
    rerender({ selectedId: missions[0].id });
    const selected = document.querySelector(".mk-wrap.sel")?.parentElement;
    const others = buttons()
      .filter((b) => !b.classList.contains("sel"))
      .map((b) => Number(b.parentElement?.style.zIndex));
    expect(selected).toBeTruthy();
    expect(Number(selected?.style.zIndex)).toBeGreaterThan(Math.max(...others));
  });

  it("adds the class unlock once when a locked mission becomes available", () => {
    const first = sampleMissions("available");
    const locked = first.map((m, i) =>
      i === 0 ? { ...m, derived: { ...m.derived, status: "locked" } } : m,
    ) as WorldMission[];
    const { rerender } = setup({
      missions: locked,
      selectedId: null,
      onSelect: vi.fn(),
    });
    expect(document.querySelectorAll(".mk-wrap.unlock")).toHaveLength(0);

    rerender({ missions: first });
    expect(document.querySelectorAll(".mk-wrap.unlock")).toHaveLength(1);

    animationEnd(buttons()[0], "unlock");
    expect(document.querySelectorAll(".mk-wrap.unlock")).toHaveLength(0);
  });

  it("plays the unlock again for a second unlock, even before the first ends", () => {
    const available = sampleMissions("available");
    const relock = (status: MissionStatus) =>
      available.map((m, i) =>
        i === 0 ? { ...m, derived: { ...m.derived, status } } : m,
      ) as WorldMission[];
    const { rerender } = setup({
      missions: relock("locked"),
      selectedId: null,
      onSelect: vi.fn(),
    });
    rerender({ missions: available });
    const first = buttons()[0];
    expect(first.classList.contains("unlock")).toBe(true);

    // Undone again, and unlocked again before the first animation ended.
    rerender({ missions: relock("locked") });
    rerender({ missions: available });
    expect(buttons()[0]).not.toBe(first);
    expect(buttons()[0].classList.contains("unlock")).toBe(true);
  });

  it("removes everything when it unmounts", () => {
    const { unmount } = setup({
      missions: sampleMissions("available"),
      selectedId: null,
      onSelect: vi.fn(),
    });
    expect(buttons().length).toBeGreaterThan(0);
    unmount();
    expect(buttons()).toHaveLength(0);
    expect(document.querySelectorAll(".z-2")).toHaveLength(0);
  });

  it("flies to a mission when it is selected", () => {
    const missions = sampleMissions("available");
    const target = missions.find((m) => m.place_read);
    if (!target) throw new Error("no mission with a place");
    const { rerender, map } = setup({
      missions,
      selectedId: null,
      onSelect: vi.fn(),
    });
    rerender({ selectedId: target.id });
    expect(map.easeTo).toHaveBeenCalledTimes(1);
  });

  it("frames the selected mission again when the insets change", () => {
    const missions = sampleMissions("available");
    const target = missions.find((m) => m.place_read);
    if (!target) throw new Error("no mission with a place");
    const { rerender, map, store } = setup({
      missions,
      selectedId: null,
      onSelect: vi.fn(),
    });
    rerender({ selectedId: target.id });
    act(() => store.set(mapInsetsAtom, { left: 0, bottom: 300 }));
    expect(map.easeTo).toHaveBeenCalledTimes(2);
  });

  it("does not frame the selected mission again after the user dragged the map", () => {
    const missions = sampleMissions("available");
    const target = missions.find((m) => m.place_read);
    if (!target) throw new Error("no mission with a place");
    const { rerender, map, store } = setup({
      missions,
      selectedId: null,
      onSelect: vi.fn(),
    });
    rerender({ selectedId: target.id });
    act(() => map.drag());
    act(() => store.set(mapInsetsAtom, { left: 0, bottom: 300 }));
    expect(map.easeTo).toHaveBeenCalledTimes(1);
  });

  it("flies again when a mission with no place was selected in between", () => {
    const missions = sampleMissions("available");
    const target = missions.find((m) => m.place_read);
    const noPlace = missions.find((m) => !m.place_read);
    if (!target || !noPlace) throw new Error("sample lacks a case");
    const { rerender, map } = setup({
      missions,
      selectedId: null,
      onSelect: vi.fn(),
    });
    rerender({ selectedId: target.id });
    rerender({ selectedId: noPlace.id });
    rerender({ selectedId: target.id });
    expect(map.easeTo).toHaveBeenCalledTimes(2);
  });

  it("flies to a mission asked for with showOnMap, then clears the request", () => {
    const missions = sampleMissions("available");
    const target = missions.find((m) => m.place_read);
    if (!target) throw new Error("no mission with a place");
    const { store, map } = setup({
      missions,
      selectedId: null,
      onSelect: vi.fn(),
    });
    act(() => store.set(showOnMapAtom, [target.id]));
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    expect(store.get(showOnMapAtom)).toBeNull();
  });

  it("flies to a mission that is not drawn, such as a dormant one", () => {
    const missions = sampleMissions("available").map((m, i) =>
      i === 0 ? { ...m, derived: { ...m.derived, status: "dormant" } } : m,
    ) as WorldMission[];
    const { store, map } = setup({
      missions,
      selectedId: null,
      onSelect: vi.fn(),
    });
    act(() => store.set(showOnMapAtom, [missions[0].id]));
    expect(map.easeTo).toHaveBeenCalledTimes(1);
  });

  it("frames several missions with the exact fitBounds options", () => {
    const missions = sampleMissions("available");
    const [a, b] = missions.filter((m) => m.place_read);
    const { store, map } = setup({
      missions,
      selectedId: null,
      onSelect: vi.fn(),
    });
    act(() => store.set(showOnMapAtom, [a.id, b.id]));

    const pa = a.place_read;
    const pb = b.place_read;
    if (!pa || !pb) throw new Error("no places");
    expect(map.setPadding).toHaveBeenCalledWith({
      top: 0,
      right: 0,
      left: 0,
      bottom: 0,
    });
    expect(map.fitBounds).toHaveBeenCalledWith(
      [
        [
          Math.min(pa.longitude, pb.longitude),
          Math.min(pa.latitude, pb.latitude),
        ],
        [
          Math.max(pa.longitude, pb.longitude),
          Math.max(pa.latitude, pb.latitude),
        ],
      ],
      { padding: 80, maxZoom: 16, duration: 900 },
    );
    expect(store.get(showOnMapAtom)).toBeNull();
  });

  it("uses 24 px of padding when the map cannot frame the places with 80", () => {
    const missions = sampleMissions("available");
    const [a, b] = missions.filter((m) => m.place_read);
    const { store, map } = setup({
      missions,
      selectedId: null,
      onSelect: vi.fn(),
    });
    map.cameraForBounds.mockReturnValue(undefined as never);
    act(() => store.set(showOnMapAtom, [a.id, b.id]));
    expect(map.fitBounds).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ padding: 24 }),
    );
  });

  it("does not animate the framing when the user prefers reduced motion", () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
    } as MediaQueryList);
    const missions = sampleMissions("available");
    const [a, b] = missions.filter((m) => m.place_read);
    const { store, map } = setup({
      missions,
      selectedId: null,
      onSelect: vi.fn(),
    });
    act(() => store.set(showOnMapAtom, [a.id, b.id]));
    expect(map.fitBounds).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ duration: 0 }),
    );
  });

  it("waits up to 5 seconds for a mission that is not in the list yet", () => {
    vi.useFakeTimers();
    const missions = sampleMissions("available");
    const known = missions.find((m) => m.place_read);
    if (!known) throw new Error("no mission with a place");
    const { store, map } = setup({
      missions,
      selectedId: null,
      onSelect: vi.fn(),
    });
    act(() => store.set(showOnMapAtom, [known.id, "not-yet-loaded"]));

    act(() => vi.advanceTimersByTime(4999));
    expect(map.easeTo).not.toHaveBeenCalled();
    expect(store.get(showOnMapAtom)).not.toBeNull();

    act(() => vi.advanceTimersByTime(1));
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    expect(store.get(showOnMapAtom)).toBeNull();
  });
});
