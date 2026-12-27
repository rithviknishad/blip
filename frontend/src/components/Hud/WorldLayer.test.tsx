import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { positionAtom } from "@/atoms/position";
import { mapIsTakenAtom } from "@/components/Chapter/moments";
import { WorldLayer } from "@/components/Hud/WorldLayer";
import { mapAtom } from "@/map/mapAtom";
import type { World } from "@/world/types";
import { act, cleanup, render } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  world: null as unknown as World,
  path: "/",
  frameMap: vi.fn(),
}));
vi.mock("@/world/useWorld", () => ({ useWorld: () => fake.world }));
vi.mock("@/map/markers/MissionMarkers", () => ({ MissionMarkers: () => null }));
vi.mock("@/map/nav/NavLayer", () => ({ NavLayer: () => null }));
vi.mock("@/ai/side-missions/SideMissions", () => ({
  SideMissions: () => null,
}));
vi.mock("@/map/visited/Visited", () => ({ Visited: () => null }));
vi.mock("@/components/Hud/useIdle", () => ({ useIdle: () => undefined }));
vi.mock("@/map/mapAtom", async () => {
  const { atom } = await import("jotai");
  return { mapAtom: atom(null), frameMap: fake.frameMap };
});
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useParams: () => null,
  useRouterState: () => fake.path,
}));

const CARD = "/missions/20000000-0000-4000-8000-000000000001";
const HERE = { latitude: 10, longitude: 76, accuracy: 12 };
const worldOf = (ready: boolean) =>
  ({
    ready,
    failed: false,
    missions: [],
    focus: null,
    local_now: "2026-12-28T06:20",
    position: null,
  }) as unknown as World;

let listeners: Record<string, (event: object) => void>;
let store: ReturnType<typeof createStore>;
let redraw: () => void;

/** The app opens at a path. The map is there, the position is not. */
function open(path: string, ready = true) {
  fake.path = path;
  fake.world = worldOf(ready);
  const tree = () => (
    <Provider store={store}>
      <WorldLayer />
    </Provider>
  );
  const { rerender } = render(tree());
  redraw = () => rerender(tree());
}
const go = (path: string) => {
  fake.path = path;
  redraw();
};
const findMe = () => act(() => store.set(positionAtom, HERE));
const move = (event: object) => act(() => listeners.movestart?.(event));

beforeEach(() => {
  listeners = {};
  store = createStore();
  store.set(mapInsetsAtom, { left: 0, bottom: 0 });
  store.set(pickingAtom, false);
  const map = {
    on: (name: string, listener: (event: object) => void) => {
      listeners[name] = listener;
    },
    off: vi.fn(),
    getContainer: () => ({ clientWidth: 390, clientHeight: 844 }),
  };
  store.set(mapAtom as never, map as never);
});
afterEach(() => {
  cleanup();
  fake.frameMap.mockClear();
});

describe("the first flight to the user", () => {
  it("happens once, with the first position", () => {
    open("/");
    expect(fake.frameMap).not.toHaveBeenCalled();
    findMe();
    expect(fake.frameMap).toHaveBeenCalledTimes(1);
    act(() => store.set(positionAtom, { ...HERE, latitude: 10.01 }));
    expect(fake.frameMap).toHaveBeenCalledTimes(1);
  });

  it("waits for the missions, which decide the zoom", () => {
    open("/", false);
    findMe();
    expect(fake.frameMap).not.toHaveBeenCalled();
    fake.world = worldOf(true);
    redraw();
    expect(fake.frameMap).toHaveBeenCalledTimes(1);
  });

  it("waits under a list until the map is back", () => {
    open("/missions");
    findMe();
    expect(fake.frameMap).not.toHaveBeenCalled();
    go("/");
    expect(fake.frameMap).toHaveBeenCalledTimes(1);
  });

  it("does not happen when the app opened at one mission", () => {
    open(CARD);
    findMe();
    go("/");
    expect(fake.frameMap).not.toHaveBeenCalled();
  });

  it("leaves a map alone that the user has moved, by wheel or fingers", () => {
    open("/");
    move({ originalEvent: new Event("wheel") });
    findMe();
    expect(fake.frameMap).not.toHaveBeenCalled();
  });

  it("stays away when a chapter has begun, because the map is there", () => {
    store.set(mapIsTakenAtom, true);
    open("/");
    findMe();
    expect(fake.frameMap).not.toHaveBeenCalled();
  });

  it("does not take a flight of the app for the user's", () => {
    open("/");
    move({});
    findMe();
    expect(fake.frameMap).toHaveBeenCalledTimes(1);
  });
});
