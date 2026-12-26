import { showOnMapAtom } from "@/atoms/hud";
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

// A marker that only puts its element into the page, as MapLibre would.
vi.mock("maplibre-gl", () => {
  class FakeMarker {
    element: HTMLElement;
    constructor({ element }: { element: HTMLElement }) {
      this.element = element;
    }
    setLngLat() {
      return this;
    }
    setOffset() {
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

afterEach(cleanup);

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

function setup(missions: WorldMission[], onSelect = vi.fn()) {
  const map = {
    easeTo: vi.fn(),
    fitBounds: vi.fn(),
    getZoom: () => 15,
  };
  const store = createStore();
  store.set(mapAtom, map as unknown as MapLibreMap);
  const ui = (list: WorldMission[]) => (
    <Provider store={store}>
      <MissionMarkers missions={list} selectedId={null} onSelect={onSelect} />
    </Provider>
  );
  const view = render(ui(missions));
  return {
    ...view,
    store,
    map,
    onSelect,
    rerender: (list: WorldMission[]) => view.rerender(ui(list)),
  };
}

const buttons = () => [
  ...document.querySelectorAll<HTMLButtonElement>(".mk-wrap"),
];

describe("MissionMarkers", () => {
  it("draws every sample mission that has a place", () => {
    setup(sampleMissions("available"));
    const withPlace = sampleWorld.missions.filter((item) => item.place);
    expect(buttons()).toHaveLength(withPlace.length);
  });

  it("hides every marker from screen readers", () => {
    setup(sampleMissions("available"));
    for (const button of buttons()) {
      expect(button.parentElement?.getAttribute("aria-hidden")).toBe("true");
    }
  });

  it("calls onSelect with the mission that was tapped", () => {
    const missions = sampleMissions("available").filter((m) => m.place_read);
    const { onSelect } = setup(missions);
    // With one status and no selection, the markers keep the sample order.
    fireEvent.click(buttons()[1]);
    expect(onSelect).toHaveBeenCalledWith(missions[1].id);
  });

  it("adds the class unlock once when a locked mission becomes available", () => {
    const first = sampleMissions("available");
    const locked = first.map((m, i) =>
      i === 0 ? { ...m, derived: { ...m.derived, status: "locked" } } : m,
    ) as WorldMission[];
    const { rerender } = setup(locked);
    expect(document.querySelectorAll(".mk-wrap.unlock")).toHaveLength(0);

    rerender(first);
    expect(document.querySelectorAll(".mk-wrap.unlock")).toHaveLength(1);

    animationEnd(buttons()[0], "unlock");
    expect(document.querySelectorAll(".mk-wrap.unlock")).toHaveLength(0);
  });

  it("removes everything when it unmounts", () => {
    const { unmount } = setup(sampleMissions("available"));
    expect(buttons().length).toBeGreaterThan(0);
    unmount();
    expect(buttons()).toHaveLength(0);
    expect(document.querySelectorAll(".z-2")).toHaveLength(0);
  });

  it("flies to a mission asked for with showOnMap, then clears the request", () => {
    const missions = sampleMissions("available");
    const target = missions.find((m) => m.place_read);
    if (!target) throw new Error("no mission with a place");
    const { store, map } = setup(missions);
    act(() => store.set(showOnMapAtom, [target.id]));
    expect(map.easeTo).toHaveBeenCalledTimes(1);
    expect(store.get(showOnMapAtom)).toBeNull();
  });
});
