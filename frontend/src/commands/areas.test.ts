import { areaGroups } from "@/commands/areas";
import { createDispatcher } from "@/commands/dispatch";
import type { DispatchDeps } from "@/commands/types";
import { db, server } from "@/mocks/server";
import type { AreaRead, Cell } from "@/types/area/area";
import { queries } from "@/Utils/request/queries";
import { createQueryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Every request that left, as "POST area/" and its body. */
let sent: { to: string; body: unknown; headers: Headers }[];
const to = () => sent.map((request) => request.to);

function setUp(yes = true) {
  const deps: DispatchDeps = {
    queryClient: createQueryClient(),
    outbox: {
      send: vi.fn(() => Promise.reject(new Error("An area is no command"))),
      pending: () => [],
      subscribe: () => () => {},
    },
    confirm: vi.fn(() => Promise.resolve(yes)),
    locate: () => Promise.reject(new Error("Nobody asked where I am")),
    searchNear: () => ({ latitude: 48.1, longitude: 2.2 }),
    openDirections: () => {},
    deriveWorld: () => ({}),
    now: () => new Date(),
    newId: () => crypto.randomUUID(),
  };
  const list = () => deps.queryClient.getQueryData(queries.areas().queryKey);
  return { ...createDispatcher(deps), deps, list };
}

const area = (cell: Cell, patch: Partial<AreaRead> = {}): AreaRead => ({
  ...db.state.areas[0]!,
  id: `40000000-0000-4000-8000-${cell.replace(/\D/g, "").padStart(12, "0")}`,
  cell,
  name: "",
  is_home: false,
  ...patch,
});
/** What the server holds. */
const saved = (cell: string) => db.state.areas.find((one) => one.cell === cell);

beforeEach(() => {
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  });
  sent = [];
  server.events.removeAllListeners();
  server.events.on("request:start", async ({ request }) => {
    const copy = request.clone();
    const { pathname, search } = new URL(copy.url);
    const entry = {
      to: `${copy.method} ${pathname.replace("/api/v1/", "")}${search}`,
      body: undefined as unknown,
      headers: copy.headers,
    };
    sent.push(entry);
    const text = await copy.text();
    entry.body = text && JSON.parse(text);
  });
});

describe("unlock_area", () => {
  it("asks for the cells, one after the other, and says nothing else", async () => {
    const { dispatch, deps, list } = setUp();
    const result = await dispatch(
      "unlock_area",
      { cells: ["10/542/361", "10/543/361"], place_name: "Merano" },
      { source: "map" },
    );
    expect(result).toMatchObject({ ok: true, undo: null });
    expect(result.ok && result.data.map(({ cell }) => cell)).toEqual([
      "10/542/361",
      "10/543/361",
    ]);
    expect(to()).toEqual([
      "GET area/?limit=500&offset=0",
      "POST area/",
      "POST area/",
    ]);
    expect(sent[1]!.body).toEqual({ cell: "10/542/361", name: "Merano" });
    const headers = sent.flatMap((request) => [...request.headers.keys()]);
    expect(headers.filter((name) => name.startsWith("blip"))).toEqual([]);
    expect(deps.outbox.send).not.toHaveBeenCalled();
    expect(deps.confirm).not.toHaveBeenCalled();
    // The map and the settings know at once.
    expect(list()?.map(({ state }) => state)).toEqual([
      "waiting",
      "waiting",
      "ready",
    ]);
  });

  it("makes the first area ever the home, with every cell of it", async () => {
    db.state.areas = [];
    const { dispatch, list } = setUp();
    await dispatch("unlock_area", {
      cells: ["10/542/361", "10/543/361"],
      place_name: "Merano",
    });
    expect(list()?.map(({ is_home }) => is_home)).toEqual([true, true]);
    await dispatch("unlock_area", { cells: ["10/1/2"] });
    expect(saved("10/1/2")?.is_home).toBe(false);
  });

  it("takes only the one in the middle as home when it has no name", async () => {
    db.state.areas = [];
    const { dispatch } = setUp();
    await dispatch("unlock_area", { cells: ["10/542/361", "10/543/361"] });
    expect(saved("10/542/361")?.is_home).toBe(true);
    expect(saved("10/543/361")?.is_home).toBe(false);
  });

  it("goes on when the home can't be written down", async () => {
    db.state.areas = [];
    server.use(
      http.patch("*/api/v1/area/:id/", () => HttpResponse.error(), {
        once: true,
      }),
    );
    const { dispatch } = setUp();
    const result = await dispatch("unlock_area", { cells: ["10/1/2"] });
    expect(result.ok).toBe(true);
  });

  it("tries a failed one again", async () => {
    db.state.areas.push(
      area("10/1/2", { state: "failed", error: "too_big", file: null }),
    );
    const { dispatch } = setUp();
    const result = await dispatch("unlock_area", { cells: ["10/1/2"] });
    expect(result.ok && result.data[0]?.state).toBe("waiting");
  });

  it("turns names and IDs into cells, without saying where the map looks", async () => {
    const { dispatch, deps } = setUp();
    const [place] = db.state.places;
    // A place of the sample world lies in its one area.
    const byId = await dispatch(
      "unlock_area",
      { place_id: place!.id },
      { source: "text" },
    );
    expect(byId.ok && byId.data[0]?.cell).toBe("10/728/483");
    const byName = await dispatch(
      "unlock_area",
      { place_name: place!.name.toUpperCase() },
      { source: "voice" },
    );
    expect(byName.ok && byName.data[0]?.cell).toBe("10/728/483");
    expect(to().join()).not.toContain("search_external");

    const lisbon = { latitude: 38.7223, longitude: -9.1393 };
    server.use(
      http.get("*/api/v1/place/search_external/", () =>
        HttpResponse.json({
          results: [
            {
              name: "Lisbon",
              address: "Portugal",
              category: "other",
              osm_id: "relation/1",
              ...lisbon,
            },
          ],
        }),
      ),
    );
    sent = [];
    const searched = await dispatch(
      "unlock_area",
      { place_name: "Lisboa" },
      { source: "text" },
    );
    // It lies near a corner of the grid. The cell of its middle comes first.
    const cells = ["10/486/392", "10/485/392", "10/486/391", "10/485/391"];
    expect(
      searched.ok && searched.data.map(({ cell, name }) => [cell, name]),
    ).toEqual(cells.map((cell) => [cell, "Lisbon"]));
    expect(searched.ok && areaGroups(searched.data)).toHaveLength(1);
    expect(to()).toEqual([
      "GET place/search_external/?q=Lisboa",
      "GET area/?limit=500&offset=0",
      ...cells.map(() => "POST area/"),
    ]);
    expect(sent.slice(2).map(({ body }) => body)).toEqual(
      cells.map((cell) => ({ cell, name: "Lisbon" })),
    );

    await deps.queryClient.fetchQuery({
      queryKey: ["place-search", "Lisbon"],
      queryFn: () => [{ osm_id: "relation/1", name: "Lisbon", ...lisbon }],
    });
    const found = await dispatch(
      "unlock_area",
      { search_result_id: "relation/1" },
      { source: "text" },
    );
    expect(found.ok && found.data[0]?.cell).toBe("10/486/392");
  });

  it("asks for four cells at most, also where the grid is fine", async () => {
    // Near the pole, more than four cells begin within 12 km.
    const { dispatch } = setUp();
    db.state.places[0]!.latitude = 78.22;
    db.state.places[0]!.longitude = 15.65;
    const { id } = db.state.places[0]!;
    const result = await dispatch("unlock_area", { place_id: id });
    expect(result.ok && result.data).toHaveLength(4);
  });

  it("finds nothing for a name that nobody knows", async () => {
    const { dispatch } = setUp();
    const result = await dispatch("unlock_area", { place_name: "Nowhere" });
    expect(result).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(to()).not.toContain("POST area/");
  });

  it("takes no cells from the AI", async () => {
    const { dispatch } = setUp();
    for (const source of ["text", "voice", "suggestion"] as const)
      expect(
        await dispatch("unlock_area", { cells: ["10/1/2"] }, { source }),
      ).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(sent).toEqual([]);
  });

  it("says why it was refused, but not when only a neighbour was", async () => {
    const limit = () =>
      HttpResponse.json(
        { errors: [{ type: "area_limit", msg: "Remove one first." }] },
        { status: 409 },
      );
    const { dispatch } = setUp();
    server.use(http.post("*/api/v1/area/", limit));
    const none = await dispatch("unlock_area", { cells: ["10/1/2"] });
    expect(!none.ok && none.error).toMatchObject({
      code: "server",
      detail: "Remove one first.",
    });

    server.resetHandlers();
    server.use(
      http.post("*/api/v1/area/", async ({ request }) => {
        const { cell } = (await request.clone().json()) as { cell: string };
        return cell === "10/1/3" ? limit() : undefined;
      }),
    );
    const some = await dispatch("unlock_area", {
      cells: ["10/1/2", "10/1/3"],
    });
    expect(some.ok && some.data.map(({ cell }) => cell)).toEqual(["10/1/2"]);
  });

  it("says that there is no connection, and keeps nothing for later", async () => {
    server.use(http.all("*/api/v1/area/", () => HttpResponse.error()));
    const { dispatch, deps } = setUp();
    const result = await dispatch("unlock_area", { cells: ["10/1/2"] });
    expect(result).toMatchObject({ ok: false, error: { code: "offline" } });
    expect(deps.outbox.send).not.toHaveBeenCalled();
  });
});

describe("remove_area", () => {
  beforeEach(() => {
    db.state.areas.push(
      area("10/542/361", { name: "Merano" }),
      area("10/543/361", { name: "Merano" }),
      area("10/1/2", { name: "Lisbon" }),
    );
  });

  it("asks first, whoever wants it, and removes every cell of the area", async () => {
    const { dispatch, deps, list } = setUp();
    const { id } = saved("10/542/361")!;
    expect(await dispatch("remove_area", { area_id: id })).toMatchObject({
      ok: true,
      undo: null,
    });
    expect(deps.confirm).toHaveBeenCalledTimes(1);
    expect(db.state.areas.map(({ name }) => name)).toEqual([
      "Harbour city",
      "Lisbon",
    ]);
    expect(list()).toHaveLength(2);
  });

  it("removes nothing after a no", async () => {
    const { dispatch } = setUp(false);
    const args = { area_name: "Lisbon" };
    const result = await dispatch("remove_area", args, { source: "text" });
    expect(result).toMatchObject({ ok: false, error: { code: "declined" } });
    expect(saved("10/1/2")).toBeDefined();
  });

  it("finds one by its name, as the AI says it", async () => {
    const { dispatch } = setUp();
    await dispatch("remove_area", { area_name: "lisbon" }, { source: "voice" });
    expect(saved("10/1/2")).toBeUndefined();
    expect(
      await dispatch("remove_area", { area_name: "Oslo" }, { source: "text" }),
    ).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("does not remove the home, nor a part of it", async () => {
    saved("10/543/361")!.is_home = true;
    const { dispatch } = setUp();
    const result = await dispatch("remove_area", { area_name: "Merano" });
    expect(!result.ok && result.error.detail).toBe(
      "Choose another home area first.",
    );
    expect(saved("10/542/361")).toBeDefined();
  });

  it("is content when another device was faster", async () => {
    server.use(
      http.delete("*/api/v1/area/:id/", () =>
        HttpResponse.json({ errors: [] }, { status: 404 }),
      ),
    );
    const { dispatch, list } = setUp();
    const result = await dispatch("remove_area", { area_name: "Lisbon" });
    expect(result.ok).toBe(true);
    expect(list()?.some(({ name }) => name === "Lisbon")).toBe(false);
  });
});

describe("set_home_area", () => {
  beforeEach(() => {
    db.state.areas.push(
      area("10/542/361", { name: "Merano" }),
      area("10/543/361", { name: "Merano" }),
    );
  });

  it("moves the home, the new one first", async () => {
    const { dispatch, deps, list } = setUp();
    const { id } = saved("10/543/361")!;
    const result = await dispatch("set_home_area", { area_id: id });
    expect(result.ok && result.data).toHaveLength(2);
    expect(deps.confirm).not.toHaveBeenCalled();
    expect(sent.slice(1).map(({ body }) => body)).toEqual([
      { is_home: true },
      { is_home: true },
      { is_home: false },
    ]);
    expect(saved("10/728/483")?.is_home).toBe(false);
    expect(list()?.filter(({ is_home }) => is_home)).toHaveLength(2);
  });

  it("asks when the AI wants it", async () => {
    const { dispatch, deps } = setUp(false);
    const args = { area_name: "Merano" };
    const result = await dispatch("set_home_area", args, { source: "text" });
    expect(deps.confirm).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(false);
    expect(saved("10/728/483")?.is_home).toBe(true);
  });
});

describe("areaGroups", () => {
  const cellsOf = (areas: AreaRead[]) =>
    areaGroups(areas).map((group) => group.map(({ cell }) => cell));

  it("joins cells of one name that touch, also around a corner", () => {
    expect(
      cellsOf([
        area("10/5/5", { name: "Lisbon" }),
        area("10/9/9", { name: "Lisbon" }),
        area("10/6/5", { name: "Porto" }),
        area("10/7/7", { name: "Lisbon" }),
        area("10/6/6", { name: "Lisbon" }),
      ]),
    ).toEqual([["10/5/5", "10/6/6", "10/7/7"], ["10/9/9"], ["10/6/5"]]);
  });

  it("leaves areas without a name alone", () => {
    expect(cellsOf([area("10/5/5"), area("10/5/6")])).toHaveLength(2);
  });
});
