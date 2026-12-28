import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { AreaPill } from "@/components/Area/AreaPill";
import { recall, remember } from "@/components/Area/auto/memory";
import { keepNoticesAtom } from "@/components/Area/useKeptAreas";
import { CLOSED } from "@/components/Voice/state";
import { setConfig } from "@/config";
import { cellBounds } from "@/map/areas";
import { mapAtom } from "@/map/mapAtom";
import { db, server } from "@/mocks/server";
import { play } from "@/sound/play";
import type { AreaRead, Cell } from "@/types/area/area";
import { reportOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { endSession, startSession } from "@/Utils/request/session";
import { voiceAtom } from "@/voice/conversation/voiceAtom";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getDefaultStore } from "jotai";
import type { Map as MapLibreMap } from "maplibre-gl";
import { http, HttpResponse } from "msw";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** What the map of the world and an area know, and when the streets are there. */
const { cityOf, openings } = vi.hoisted(() => ({
  cityOf: vi.fn((_cities: unknown, _cells: readonly string[]) => ""),
  openings: [] as (() => void)[],
}));
vi.mock("@/map/tiles", () => ({
  absolute: (url: string) => url,
  groundOf: () => Promise.resolve({ rect: [5, 5, 6, 6] }),
  worldTile: () => Promise.resolve(new ArrayBuffer(0)),
  detailTile: () => Promise.resolve(new ArrayBuffer(0)),
}));
vi.mock("@/components/Area/cities", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  cityOf,
}));
vi.mock("@/components/Area/lights", () => ({
  lightUp: (_map: unknown, _cells: unknown, onOpen: () => void) => {
    openings.push(onOpen);
    return () => {};
  },
}));

vi.mock("@/sound/play", () => ({ play: vi.fn() }));

const store = getDefaultStore();
/** What was heard so far. */
const heard = () => vi.mocked(play).mock.calls.map(([name]) => name);
const CELL = "10/5/5";
/** Where the whole screen looks. */
let cell: Cell;
let zoom: number;
let listeners: (() => void)[];
const moveTo = (to: Cell, at = 12) =>
  act(() => {
    cell = to;
    zoom = at;
    listeners.forEach((listener) => listener());
  });

const area = (patch: Partial<AreaRead> = {}): AreaRead => ({
  ...db.state.areas[0]!,
  id: "40000000-0000-4000-8000-0000000000aa",
  cell: CELL,
  name: "",
  is_home: false,
  ...patch,
});

function renderPill() {
  render(
    <QueryClientProvider client={queryClient}>
      <AreaPill />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
/** The list as it is on the server now. */
const listNow = () =>
  act(() => queryClient.refetchQueries({ queryKey: queries.areas().queryKey }));

beforeEach(() => {
  [cell, zoom, listeners] = [CELL, 12, []];
  openings.length = 0;
  cityOf.mockReturnValue("");
  const middle = () => {
    const { west, east, north, south } = cellBounds(cell);
    const at = { lng: (west + east) / 2, lat: (north + south) / 2 };
    return { ...at, wrap: () => at };
  };
  const map = {
    getContainer: () => ({ clientWidth: 390, clientHeight: 844 }),
    getVerticalFieldOfView: () => 36.87,
    getPitch: () => 60,
    getZoom: () => zoom,
    getCenter: middle,
    unproject: middle,
    on: (type: string, listener: () => void) =>
      type === "moveend" && listeners.push(listener),
    off: () => {},
  };
  store.set(mapAtom, map as unknown as MapLibreMap);
  store.set(mapInsetsAtom, { left: 0, bottom: 0 });
  store.set(pickingAtom, false);
  store.set(keepNoticesAtom, []);
  vi.mocked(play).mockClear();
  startSession({
    access: `mock-access.${Date.now() + 60_000}.x`,
    refresh: "mock-refresh.x",
  });
  reportOnline(true);
});
afterEach(() => {
  store.set(mapAtom, null);
  endSession();
});

const pill = () => screen.findByRole("button", { name: "Unlock this area" });

describe("locked ground", () => {
  it("is offered, asked for with one tap, and says when it is open", async () => {
    const user = renderPill();
    await user.click(await pill());
    expect(await screen.findByRole("status")).toHaveTextContent(/^Unlocking$/);
    expect(db.state.areas.map((one) => [one.cell, one.name])).toContainEqual([
      CELL,
      "",
    ]);

    await listNow(); // waiting
    await listNow(); // cutting
    expect(screen.getByRole("status")).toHaveTextContent(/^Unlocking$/);
    await listNow(); // ready
    // Until the streets are there, it is not open.
    await waitFor(() => expect(openings).toHaveLength(1));
    expect(screen.getByRole("status")).toHaveTextContent(/^Unlocking$/);
    // It is heard with the mist that breaks up, and not with the tap.
    expect(heard()).toEqual([]);
    act(() => openings[0]!());
    expect(heard()).toEqual(["area"]);
    expect(screen.getByRole("status")).toHaveTextContent("Area unlocked");
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull(), {
      timeout: 4000,
    });
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("is called after its city, also on the server", async () => {
    cityOf.mockImplementation((_, cells) =>
      cells.includes(CELL) ? "Lisbon" : "",
    );
    const user = renderPill();
    await user.click(
      await screen.findByRole("button", { name: "Unlock Lisbon" }),
    );
    expect(await screen.findByText("Unlocking Lisbon")).toBeVisible();
    await waitFor(() =>
      expect(db.state.areas.at(-1)).toMatchObject({
        cell: CELL,
        name: "Lisbon",
      }),
    );
  });

  it("is not offered from far away or over open ground, and says what it needs", async () => {
    renderPill();
    await pill();
    moveTo(CELL, 8.9);
    expect(screen.queryByRole("button")).toBeNull();
    moveTo("10/728/483"); // the area of the sample world
    expect(screen.queryByRole("button")).toBeNull();
    moveTo(CELL);
    expect(await pill()).toBeVisible();
    act(() => reportOnline(false));
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Unlocking needs a connection")).toBeVisible();
    moveTo("10/728/483");
    expect(screen.queryByRole("status")).toBeNull();
    moveTo(CELL);
    act(() => reportOnline(true));
    expect(await pill()).toBeVisible();
  });

  it("makes room for a sheet and for the pin", async () => {
    renderPill();
    await pill();
    act(() => store.set(mapInsetsAtom, { left: 0, bottom: 300 }));
    expect(screen.queryByRole("button")).toBeNull();
    act(() => store.set(mapInsetsAtom, { left: 0, bottom: 0 }));
    await pill();
    act(() => store.set(pickingAtom, true));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("waits while there is a notice, and while I talk to Blip", async () => {
    renderPill();
    await pill();
    act(() => void toast("Post the parcel saved", { id: "one" }));
    await waitFor(() => expect(screen.queryByRole("button")).toBeNull());
    act(() => void toast.dismiss("one"));
    await pill();
    act(() => store.set(voiceAtom, { type: "silent", early: false }));
    expect(screen.queryByRole("button")).toBeNull();
    act(() => store.set(voiceAtom, CLOSED));
    await pill();
  });

  it("is not offered where the map file of an old installation is", async () => {
    setConfig({ api_url: "http://api.test", tiles_url: "/tiles/city.pmtiles" });
    renderPill();
    await listNow();
    moveTo("10/9/9");
    await pill();
    moveTo(CELL);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("a failure", () => {
  it.each([
    ["source_unavailable", "The map source isn't answering."],
    ["too_big", "It's too big for your server."],
    ["no_space", "Your server has no space left."],
  ] as const)("says why (%s), and tries again", async (error, words) => {
    db.state.areas.push(
      area({ state: "failed", error, file: null, name: "Lisbon" }),
    );
    const user = renderPill();
    expect(await screen.findByText("Lisbon didn't unlock")).toBeVisible();
    expect(screen.getByText(words)).toBeVisible();
    // It failed on another day, so it is seen and not heard.
    expect(heard()).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Unlocking Lisbon")).toBeVisible();
    expect(db.state.areas.at(-1)).toMatchObject({ error: null });
  });

  it("makes an area mine that Blip had asked for by itself", async () => {
    db.state.areas.push(
      area({ state: "failed", error: "no_space", file: null }),
    );
    remember(() => ({ seen: { [CELL]: Date.now() } }));
    const user = renderPill();
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(recall().seen).toEqual({}));
  });

  it("says what the server says when it refuses, and only there", async () => {
    server.use(
      http.post("*/api/v1/area/", () =>
        HttpResponse.json(
          { errors: [{ type: "area_limit", msg: "Remove one first." }] },
          { status: 409 },
        ),
      ),
    );
    const user = renderPill();
    await user.click(await pill());
    expect(await screen.findByText("This area didn't unlock")).toBeVisible();
    expect(screen.getByText("Remove one first.")).toBeVisible();
    expect(heard()).toEqual(["wrong"]);
    moveTo("10/9/9");
    expect(await pill()).toBeVisible();
    moveTo(CELL);
    server.resetHandlers();
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Unlocking")).toBeVisible();
  });
});

it("is heard once when an area fails that was on its way, and not when I look there again", async () => {
  db.state.areas.push(area({ state: "waiting", file: null }));
  renderPill();
  await screen.findByText("Unlocking");
  sessionStorage.setItem(
    "blip.mock.area",
    JSON.stringify([{ body: { state: "failed", error: "too_big" } }]),
  );
  await listNow(); // cutting
  await listNow(); // failed
  await screen.findByText("This area didn't unlock");
  // The list changes for another reason.
  db.state.areas.push(area({ id: crypto.randomUUID(), cell: "10/9/9" }));
  await listNow();
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(heard()).toEqual(["wrong"]);
  moveTo("10/7/7");
  await pill();
  moveTo(CELL);
  await screen.findByText("This area didn't unlock");
  expect(heard()).toEqual(["wrong"]);
});

it("goes from open to on its way when the server cuts an area again", async () => {
  db.state.areas.push(area({ name: "Lisbon" }));
  renderPill();
  await listNow();
  expect(screen.queryByRole("button")).toBeNull();
  Object.assign(db.state.areas.at(-1)!, { state: "waiting", file: null });
  await listNow();
  expect(await screen.findByText("Unlocking Lisbon")).toBeVisible();
});

describe("a word about this device", () => {
  const lost = [
    area({ name: "Lisbon" }),
    area({ name: "Oslo", cell: "10/9/9" }),
  ];

  it("is said once, and goes with a no", async () => {
    moveTo("10/728/483");
    store.set(keepNoticesAtom, [{ kind: "lost", areas: lost }]);
    const user = renderPill();
    expect(await screen.findByText("2 areas gone")).toBeVisible();
    expect(screen.getByRole("button", { name: "Load" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(store.get(keepNoticesAtom)).toEqual([]);
  });

  it("asks about a big area with its name and its size", async () => {
    moveTo("10/728/483");
    const big = area({ name: "Lisbon", bytes: 71_200_000 });
    store.set(keepNoticesAtom, [{ kind: "ask", areas: [big] }]);
    renderPill();
    expect(await screen.findByText("Keep for offline?")).toBeVisible();
    expect(screen.getByText("Lisbon, 71 MB")).toBeVisible();
    expect(screen.getByRole("button", { name: "Keep" })).toBeVisible();
  });

  it("waits while there is something to say about the ground", async () => {
    store.set(keepNoticesAtom, [{ kind: "lost", areas: lost }]);
    renderPill();
    expect(await pill()).toBeVisible();
    expect(screen.queryByText("2 areas gone")).toBeNull();
  });
});
