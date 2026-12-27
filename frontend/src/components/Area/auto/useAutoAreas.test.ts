import { positionAtom } from "@/atoms/position";
import {
  aheadAtom,
  recall,
  remember,
  wanted,
} from "@/components/Area/auto/memory";
import { useAutoAreas } from "@/components/Area/auto/useAutoAreas";
import type { Sight } from "@/components/Area/sight";
import { STORAGE_KEYS } from "@/lib/storage";
import type { Fix } from "@/location/arrival";
import { cellAt, cellBounds, type Rect } from "@/map/areas";
import { db, server } from "@/mocks/server";
import type { AreaRead, Cell } from "@/types/area/area";
import type { MissionRead } from "@/types/mission/mission";
import type { PlaceRead } from "@/types/place/place";
import { reportOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { endSession, startSession } from "@/Utils/request/session";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { http, HttpResponse } from "msw";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rideFrom, type Leg } from "../../../../tests/fixtures/tracks/far";

const { device, dropArea, note } = vi.hoisted(() => ({
  /** Whoever watches the position. */
  device: new Set<(fix: object) => void>(),
  dropArea: vi.fn((_file: string) => Promise.resolve()),
  note: vi.fn(),
}));
vi.mock("@/location/watchFixes", () => ({
  watchFixes: (onFix: (fix: object) => void) => {
    device.add(onFix);
    return () => device.delete(onFix);
  },
}));
vi.mock("@/lib/keptAreas", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  dropArea,
  note,
}));

const store = getDefaultStore();
const NOW = Date.parse("2026-12-28T12:00:00+05:30");
const DAY = 24 * 60 * 60_000;
const HOME = "10/728/483";
const FAR: Cell = "10/542/361";
const FARTHER: Cell = "10/1/2";
const middleOf = (cell: Cell) => {
  const { west, east, north, south } = cellBounds(cell);
  return { latitude: (north + south) / 2, longitude: (west + east) / 2 };
};

/** Every body that went to the areas, and every address that was asked for. */
let bodies: string[];
let addresses: string[];
const cells = () =>
  bodies.map((body) => (JSON.parse(body) as { cell: Cell }).cell);

function signIn() {
  startSession({
    access: `mock-access.${NOW + 400 * DAY}.x`,
    refresh: "mock-refresh.x",
  });
}

const placeIn = (cell: Cell): PlaceRead => ({
  ...db.state.places[0]!,
  id: crypto.randomUUID(),
  ...middleOf(cell),
});
const missionAt = (place: PlaceRead | null): MissionRead => ({
  ...db.state.missions[0]!,
  id: crypto.randomUUID(),
  place: place?.id ?? null,
});
const area = (cell: Cell, patch: Partial<AreaRead> = {}): AreaRead => ({
  ...db.state.areas[0]!,
  id: crypto.randomUUID(),
  cell,
  name: "",
  is_home: false,
  ...patch,
});

const refresh = () => act(() => queryClient.refetchQueries());
/** Until whatever began is over. */
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r));
  });

async function open({
  sight = null as Sight | null,
  city = null as Rect | null,
} = {}) {
  await queryClient.fetchQuery(queries.me());
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  const hook = renderHook((props) => useAutoAreas(props.sight, props.city), {
    wrapper,
    initialProps: { sight, city },
  });
  await waitFor(() => expect(recall().missions).not.toBeNull());
  await settle();
  return hook;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  device.clear();
  dropArea.mockClear();
  note.mockClear();
  store.set(aheadAtom, true);
  store.set(positionAtom, null);
  remember(() => ({
    seen: {},
    ride: { date: "", asked: 0 },
    missions: null,
  }));
  signIn();
  reportOnline(true);
  [bodies, addresses] = [[], []];
  server.events.removeAllListeners();
  server.events.on("request:start", async ({ request }) => {
    addresses.push(`${request.method} ${request.url}`);
    if (request.method !== "GET") bodies.push(await request.clone().text());
  });
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "connection");
  endSession();
});

describe("a mission on locked ground", () => {
  it("asks for its cell once, and those that were there do not", async () => {
    const old = placeIn(FARTHER);
    db.state.places.push(old);
    db.state.missions.push(missionAt(old));
    await open();
    expect(bodies).toEqual([]);

    const place = placeIn(FAR);
    db.state.places.push(place);
    db.state.missions.push(missionAt(place), missionAt(null));
    await refresh();
    await settle();
    // Nothing but the cell: not the place, and not where it is.
    expect(bodies).toEqual([`{"cell":"${FAR}","name":""}`]);
    expect(recall().seen).toEqual({ [FAR]: NOW });

    // A second one there, and the same one after I removed the area.
    db.state.missions.push(missionAt(place));
    await refresh();
    await settle();
    db.state.areas = db.state.areas.filter(({ cell }) => cell !== FAR);
    await refresh();
    await settle();
    expect(bodies).toHaveLength(1);
    expect(recall().seen).toEqual({});
  });

  it("asks when it moves there, or its place does", async () => {
    const [mission] = db.state.missions;
    await open();
    const place = placeIn(FAR);
    db.state.places.push(place);
    await refresh();
    await settle();
    expect(bodies).toEqual([]);

    mission!.place = place.id;
    await refresh();
    await waitFor(() => expect(cells()).toEqual([FAR]));
    Object.assign(place, middleOf(FARTHER));
    await refresh();
    await waitFor(() => expect(cells()).toEqual([FAR, FARTHER]));
  });

  it("asks for nothing on open ground", async () => {
    // The one map file of an older installation has no area in the list.
    const [, x, y] = FAR.split("/").map(Number) as [number, number, number];
    db.state.areas.push(area(FARTHER, { state: "failed", file: null }));
    await open({ city: [x, y, x + 1, y + 1] });
    const [one, two] = [placeIn(FAR), placeIn(FARTHER)];
    db.state.places.push(one, two);
    db.state.missions.push(missionAt(one), missionAt(two));
    await refresh();
    await settle();
    expect(bodies).toEqual([]);
  });

  it("asks later when nobody answers, and never again after a no", async () => {
    await open();
    server.use(
      http.post("*/api/v1/area/", () => HttpResponse.error(), { once: true }),
    );
    const place = placeIn(FAR);
    db.state.places.push(place);
    db.state.missions.push(missionAt(place));
    await refresh();
    await settle();
    expect(cells()).toEqual([FAR]);
    expect(db.state.areas).toHaveLength(1);
    act(() => reportOnline(true));
    await waitFor(() => expect(cells()).toEqual([FAR, FAR]));
    expect(db.state.areas).toHaveLength(2);

    server.use(
      http.post("*/api/v1/area/", () =>
        HttpResponse.json(
          { errors: [{ type: "area_limit", msg: "Remove one first." }] },
          { status: 409 },
        ),
      ),
    );
    const next = placeIn(FARTHER);
    db.state.places.push(next);
    db.state.missions.push(missionAt(next));
    await refresh();
    await settle();
    await refresh();
    await settle();
    expect(cells()).toEqual([FAR, FAR, FARTHER]);
  });

  it("asks for nothing when another account signs in", async () => {
    await open();
    act(() => {
      endSession();
      signIn();
    });
    expect(recall().missions).toBeNull();
    const place = placeIn(FAR);
    db.state.places.push(place);
    db.state.missions.push(missionAt(place));
    await refresh();
    await settle();
    expect(bodies).toEqual([]);
  });
});

describe("on a ride", () => {
  const EAST = 90;
  const legs = (minutes: number, speed = 30): Leg[] => [
    { minutes, speed, course: EAST },
  ];
  const cellsEast = (count: number) =>
    Array.from({ length: count }, (_, i) => `10/${729 + i}/483`);

  /** The phone says where it is, every 5 seconds. */
  async function ride(way: Leg[], from = middleOf(HOME)) {
    act(() => store.set(positionAtom, { ...from, accuracy: 10 }));
    const start = Date.now();
    const steps = rideFrom(from, way, { every: 5 });
    for (const { fix } of steps) {
      vi.setSystemTime(start + fix.at);
      const [asked, sent] = [recall().ride.asked, bodies.length];
      const now: Fix = { ...fix, at: Date.now() };
      act(() => device.forEach((tell) => tell(now)));
      if (recall().ride.asked === asked) continue;
      // It is in the list before the next position.
      await vi.waitFor(() => expect(bodies.length).toBeGreaterThan(sent));
      await settle();
    }
    return steps.at(-1)!.spot;
  }

  it("asks for the next cell, and says nothing else", async () => {
    await open();
    const end = await ride(legs(46));
    expect(cells()).toEqual(cellsEast(3));
    expect(bodies[0]).toBe('{"cell":"10/729/483","name":""}');
    // No position left, in no form.
    expect(end.longitude).toBeGreaterThan(76.7);
    const all = [...addresses, ...bodies].join();
    expect(all).not.toMatch(/\d\.\d{2}|near|latitude/);
    expect(Object.keys(recall().seen)).toEqual(cellsEast(3));
    expect(localStorage.getItem(STORAGE_KEYS.autoAreas)).not.toMatch(/\d\.\d/);
  });

  it("asks 6 times a day at most, and again on the next one", async () => {
    await open();
    remember(() => ({ ride: { date: "2026-12-28", asked: 4 } }));
    const end = await ride(legs(60));
    expect(cells()).toEqual(cellsEast(2));
    // It is written down, so a reload knows it too.
    const kept = localStorage.getItem(STORAGE_KEYS.autoAreas);
    expect(JSON.parse(kept!)).toMatchObject({
      ride: { date: "2026-12-28", asked: 6 },
    });
    // My day ends at midnight of my own timezone.
    vi.setSystemTime(Date.parse("2026-12-29T00:01:00+05:30"));
    await ride(legs(5), end);
    expect(cells()).toHaveLength(3);
    expect(recall().ride).toEqual({ date: "2026-12-29", asked: 1 });
  });

  it("asks for nothing when it is switched off", async () => {
    await open();
    act(() => store.set(aheadAtom, false));
    await ride(legs(20));
    expect(device.size).toBe(0);
    expect(bodies).toEqual([]);
  });

  it("does not ask for the position by itself", async () => {
    await open();
    expect(device.size).toBe(0);
  });

  it("asks for nothing while I save data", async () => {
    Object.assign(navigator, { connection: { saveData: true } });
    await open();
    await ride(legs(20));
    expect(bodies).toEqual([]);
    expect(recall().ride.asked).toBe(0);
  });

  it("does not count what never left, and tries it again", async () => {
    await open();
    server.use(
      http.post("*/api/v1/area/", () => HttpResponse.error(), { once: true }),
    );
    const end = await ride(legs(12));
    expect(cells()).toEqual(["10/729/483"]);
    expect(recall()).toMatchObject({ seen: {}, ride: { asked: 0 } });
    act(() => reportOnline(true));
    await ride(legs(5), end);
    expect(cells()).toEqual(["10/729/483", "10/729/483"]);
    expect(recall().ride.asked).toBe(1);
  });

  it("rests for a while after a no", async () => {
    await open();
    server.use(
      http.post("*/api/v1/area/", () =>
        HttpResponse.json(
          { errors: [{ type: "area_limit", msg: "Remove one first." }] },
          { status: 409 },
        ),
      ),
    );
    await ride(legs(11));
    // In the 9 minutes after the first one, one more.
    expect(cells()).toEqual(["10/729/483", "10/729/483"]);
    expect(recall()).toMatchObject({ seen: {}, ride: { asked: 2 } });
  });

  it("waits until it knows what is open", async () => {
    await open();
    // As at the start, before the server has answered.
    act(() => {
      void queryClient.invalidateQueries({
        queryKey: queries.areas().queryKey,
        refetchType: "none",
      });
    });
    await ride(legs(12));
    expect(bodies).toEqual([]);
  });
});

describe("an area that came by itself", () => {
  const long = NOW - 61 * DAY;

  it("goes from this device when nobody looks at it, and stays on the server", async () => {
    const [old, home, mine] = [
      area(FAR),
      area(FARTHER, { is_home: true }),
      area("10/3/4"),
    ];
    db.state.areas.push(old, home, mine);
    remember(() => ({ seen: { [FAR]: long, [FARTHER]: long } }));
    await open();
    await waitFor(() => expect(dropArea).toHaveBeenCalledTimes(1));
    expect(dropArea).toHaveBeenCalledWith(old.file);
    // And it is not fetched again, as if I had said no.
    expect(note).toHaveBeenCalledWith([FAR], "asked");
    expect(recall().seen).toEqual({ [FARTHER]: long });
    expect(db.state.areas).toContain(old);
    expect(addresses.filter((to) => !to.startsWith("GET"))).toEqual([]);
  });

  it("stays when I look at it, and not when a whole country is in view", async () => {
    db.state.areas.push(area(FAR));
    const seen = { [FAR]: NOW - 59 * DAY };
    remember(() => ({ seen }));
    const spots = [middleOf(FAR), middleOf(HOME)];
    const sight = (zoom: number): Sight => ({
      zoom,
      middle: spots[0]!,
      spots,
    });
    const { rerender } = await open({ sight: sight(6) });
    expect(recall().seen).toEqual(seen);
    rerender({ sight: sight(12), city: null });
    expect(recall().seen).toEqual({ [FAR]: NOW });
    expect(dropArea).not.toHaveBeenCalled();
  });

  it("stays when I want it myself", async () => {
    db.state.areas.push(area(FAR));
    remember(() => ({ seen: { [FAR]: long } }));
    wanted([FAR]);
    await open();
    expect(dropArea).not.toHaveBeenCalled();
  });
});

it("knows the cells of these tests", () => {
  expect(cellAt(middleOf(FAR))).toBe(FAR);
});
