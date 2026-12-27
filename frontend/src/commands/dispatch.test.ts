import { createDispatcher } from "@/commands/dispatch";
import { passThroughOutbox, type OutgoingWrite } from "@/commands/outbox";
import { brokenStore, fakeDevice } from "@/commands/outbox/fakeDevice";
import type { QueueStore } from "@/commands/outbox/store";
import { withQueue } from "@/commands/outbox/withQueue";
import type { DispatchDeps } from "@/commands/types";
import { deriveWorld } from "@/engine";
import type { DerivedWorld } from "@/engine/types";
import { LocationError } from "@/lib/geolocation";
import { seed } from "@/mocks/db";
import { db, server } from "@/mocks/server";
import type { EventSource } from "@/types/event/event";
import type { PlaceRead } from "@/types/place/place";
import { queries } from "@/Utils/request/queries";
import { createQueryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

const NOW = new Date("2027-03-01T20:00:00.000Z");
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const position = { latitude: 1.23456789, longitude: 2, source: "pin" } as const;

function setUp(
  replace: Partial<DispatchDeps> = {},
  store: QueueStore = fakeDevice().openTab(),
) {
  const sent: OutgoingWrite[] = [];
  const deps: DispatchDeps = {
    queryClient: createQueryClient(),
    outbox: {
      ...passThroughOutbox,
      send: (write) => {
        sent.push(write);
        return passThroughOutbox.send(write);
      },
    },
    confirm: vi.fn(() => Promise.resolve(true)),
    locate: vi.fn(() => Promise.resolve({ latitude: 3, longitude: 4 })),
    searchNear: () => null,
    openDirections: vi.fn(),
    deriveWorld: () => ({}),
    now: () => NOW,
    newId: () => crypto.randomUUID(),
    ...replace,
  };
  return { ...createDispatcher(withQueue(deps, store)), deps, sent };
}

const header = (write: OutgoingWrite, name: string) =>
  (write.headers as Record<string, string>)[name];
const events = () => db.state.events.map(({ event }) => event);
const [place] = db.state.places;
const [mission] = db.state.missions;

beforeEach(() => {
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  });
});

describe("checking", () => {
  it("sends nothing when the arguments are wrong", async () => {
    const { dispatch, sent, deps } = setUp();
    const result = await dispatch("save_place", { name: "" });
    expect(result).toMatchObject({
      ok: false,
      undo: null,
      error: { code: "invalid" },
    });
    expect(!result.ok && result.error.fields.map(({ path }) => path)).toContain(
      "name",
    );
    expect(sent).toEqual([]);
    expect(deps.confirm).not.toHaveBeenCalled();
  });

  it("runs nothing of a batch when one command is wrong", async () => {
    const { dispatchBatch, sent } = setUp();
    const { ok, results } = await dispatchBatch([
      { name: "delete_place", args: { place_id: place.id } },
      { name: "launch_rocket", args: {} },
    ]);
    expect(ok).toBe(false);
    expect(results.map((item) => !item.ok && item.error.code)).toEqual([
      "not_run",
      "invalid",
    ]);
    expect(sent).toEqual([]);
  });

  it.each(["text", "voice", "suggestion"] as const)(
    "refuses a position from the AI (%s) and sends nothing",
    async (source) => {
      const { dispatch, sent } = setUp();
      const args = { name: "Somewhere", position };
      const result = await dispatch("save_place", args, { source });
      expect(result).toMatchObject({ ok: false, error: { code: "invalid" } });
      expect(sent).toEqual([]);
      expect(events()).toEqual([]);
    },
  );

  it("takes the same position from the map, rounded to six decimals", async () => {
    const { dispatch, sent } = setUp();
    const args = { name: "Somewhere", position };
    const result = await dispatch("save_place", args, { source: "map" });
    expect(result.ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toMatchObject({ latitude: 1.234568, source: "pin" });
  });
});

describe("who hears of it", () => {
  const add = (name: string) => ({
    name: "save_place",
    args: { name, use_current_location: true },
  });

  it("each request once, also with several commands, and also when it failed", async () => {
    const onDone = vi.fn();
    const { dispatch, dispatchBatch } = setUp({ onDone });
    const both = await dispatchBatch([add("A"), add("B")]);
    expect(onDone).toHaveBeenCalledExactlyOnceWith(both);
    await dispatch("delete_place", { place_id: crypto.randomUUID() });
    expect(onDone).toHaveBeenCalledTimes(2);
    expect(onDone.mock.lastCall?.[0]).toMatchObject({ ok: false });
  });

  it("not of what never ran", async () => {
    const onDone = vi.fn();
    const confirm = () => Promise.resolve(false);
    const { dispatch, dispatchBatch } = setUp({ onDone, confirm });
    await dispatch("delete_place", { place_id: place.id }, { source: "text" });
    await dispatchBatch([{ name: "no_such_command", args: {} }]);
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("the yes", () => {
  it("stops everything when the user says no", async () => {
    const { dispatchBatch, sent, deps } = setUp({
      confirm: vi.fn(() => Promise.resolve(false)),
    });
    const { results, undo } = await dispatchBatch(
      [
        { name: "save_place", args: { name: "A", use_current_location: true } },
        { name: "delete_place", args: { place_id: place.id } },
      ],
      { source: "voice" },
    );
    expect(deps.confirm).toHaveBeenCalledExactlyOnceWith({
      source: "voice",
      // Everything that a no stops and a yes starts, not only the delete.
      commands: [
        { name: "save_place", args: { name: "A", use_current_location: true } },
        { name: "delete_place", args: { place_id: place.id } },
      ],
    });
    expect(results.map((item) => !item.ok && item.error.code)).toEqual([
      "declined",
      "declined",
    ]);
    expect(undo).toBeNull();
    expect(sent).toEqual([]);
  });

  it("is not asked for a harmless command", async () => {
    const { dispatch, deps } = setUp();
    await dispatch("save_place", { name: "A", use_current_location: true });
    expect(deps.confirm).not.toHaveBeenCalled();
  });
});

describe("headers", () => {
  it("names the command, the batch, the source and the time", async () => {
    const { dispatch, sent } = setUp();
    const source: EventSource = "map";
    const { batch_id } = await dispatch(
      "save_place",
      { name: "A", position },
      { source },
    );
    expect(sent[0].headers).toEqual({
      "Blip-Command-Id": expect.stringMatching(UUID) as string,
      "Blip-Batch-Id": batch_id,
      "Blip-Source": "map",
      "Blip-Occurred-At": NOW.toISOString(),
    });
    expect(batch_id).toMatch(UUID);
    expect(events()).toMatchObject([
      { verb: "created", batch_id, source, occurred_at: NOW.toISOString() },
    ]);
  });

  it("gives a batch one batch ID and every write its own command ID", async () => {
    const { dispatchBatch, sent } = setUp();
    const { batch_id, ok } = await dispatchBatch(
      [
        {
          name: "create_mission",
          args: {
            title: "Shift",
            kind: "main",
            recurrence: { type: "roster" },
            days: [{ date: "2027-03-02", window_start: "09:00" }],
          },
        },
        { name: "save_place", args: { name: "A", use_current_location: true } },
      ],
      { source: "text" },
    );
    expect(ok).toBe(true);
    // A mission with days takes two writes.
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((w) => header(w, "Blip-Batch-Id")))).toEqual(
      new Set([batch_id]),
    );
    expect(new Set(sent.map((w) => header(w, "Blip-Command-Id"))).size).toBe(3);

    const other = await dispatchBatch([
      { name: "save_place", args: { name: "B", use_current_location: true } },
    ]);
    expect(other.batch_id).not.toBe(batch_id);
  });

  // Where it can be kept, the outbox sends it again by itself: outbox.test.ts.
  it("uses the same IDs when an unanswered create that was not kept is tried again", async () => {
    let lost = true;
    const sent: OutgoingWrite[] = [];
    const outbox: DispatchDeps["outbox"] = {
      ...passThroughOutbox,
      async send(write) {
        sent.push(write);
        const answer = await passThroughOutbox.send(write);
        if (!lost) return answer as never;
        lost = false;
        const { NetworkError } = await import("@/Utils/request/types");
        throw new NetworkError();
      },
    };
    const { dispatch } = setUp({ outbox }, brokenStore);
    const before = db.state.places.length;
    const args = { name: "Once", position };
    expect(await dispatch("save_place", args)).toMatchObject({
      ok: false,
      error: { code: "offline" },
    });
    expect((await dispatch("save_place", args)).ok).toBe(true);
    expect(sent[1].command_id).toBe(sent[0].command_id);
    expect(sent[1].body).toEqual(sent[0].body);
    expect(db.state.places).toHaveLength(before + 1);

    // After an answer, the same words mean a new place.
    await dispatch("save_place", args);
    expect(sent[2].command_id).not.toBe(sent[0].command_id);
  });
});

describe("undo", () => {
  it("brings back a deleted place and its missions", async () => {
    const { dispatch, deps } = setUp();
    const used = db.state.missions.find((item) => item.place !== null)!;
    const place_id = used.place!;
    const cached = () => deps.queryClient.fetchQuery(queries.places());
    await cached();
    const result = await dispatch("delete_place", { place_id });
    expect(result.ok).toBe(true);
    expect(
      deps.queryClient
        .getQueryData<PlaceRead[]>(queries.places().queryKey)
        ?.some(({ id }) => id === place_id),
    ).toBe(false);

    const undone = await result.undo!();
    expect(undone).toMatchObject({ ok: true, data: [{ verb: "undone" }] });
    expect(db.state.places.some(({ id }) => id === place_id)).toBe(true);
    expect(db.state.missions.find(({ id }) => id === used.id)?.place).toBe(
      place_id,
    );
    expect((await cached()).some(({ id }) => id === place_id)).toBe(true);
  });

  it("reverts a whole batch at once, and nothing else", async () => {
    const { dispatch, dispatchBatch } = setUp();
    await dispatch("save_place", { name: "Stays", position });
    const names = () => db.state.places.map(({ name }) => name);
    const before = names();
    const { undo } = await dispatchBatch(
      [
        { name: "save_place", args: { name: "A", use_current_location: true } },
        { name: "save_place", args: { name: "B", use_current_location: true } },
      ],
      { source: "voice" },
    );
    expect(names()).toEqual([...before, "A", "B"]);
    expect(await undo!()).toMatchObject({ ok: true });
    expect(names()).toEqual(before);
    const last = events().slice(-2);
    expect(last.map(({ verb, source }) => [verb, source])).toEqual([
      ["undone", "voice"],
      ["undone", "voice"],
    ]);
  });

  it("can revert one command of a batch", async () => {
    const { dispatchBatch } = setUp();
    const { results } = await dispatchBatch([
      { name: "save_place", args: { name: "A", position } },
      { name: "save_place", args: { name: "B", position } },
    ]);
    expect((await results[0].undo!()).ok).toBe(true);
    const names = db.state.places.map(({ name }) => name);
    expect(names).toContain("B");
    expect(names).not.toContain("A");
  });

  it("still covers what was done before a failure", async () => {
    const { dispatchBatch } = setUp();
    const missing = "20000000-0000-4000-8000-0000000000ff";
    const before = db.state.places.length;
    const { ok, results, undo } = await dispatchBatch([
      { name: "save_place", args: { name: "A", position } },
      {
        name: "complete",
        args: { mission_id: missing, occurrence_date: "2027-03-01" },
      },
      { name: "delete_place", args: { place_id: place.id } },
    ]);
    expect(ok).toBe(false);
    expect(results.map((item) => item.ok || item.error.code)).toEqual([
      true,
      "not_found",
      "not_run",
    ]);
    expect(db.state.places).toHaveLength(before + 1);
    await undo!();
    expect(db.state.places).toHaveLength(before);
  });

  it("without an event takes back the last request that still counts", async () => {
    const { dispatch } = setUp();
    await dispatch("save_place", { name: "First", position });
    await dispatch("save_place", { name: "Second", position });
    const names = () => db.state.places.map(({ name }) => name);
    expect((await dispatch("undo", {})).ok).toBe(true);
    expect(names()).toContain("First");
    expect(names()).not.toContain("Second");
    expect((await dispatch("undo", {})).ok).toBe(true);
    expect(names()).not.toContain("First");
    expect(await dispatch("undo", {})).toMatchObject({
      ok: false,
      error: { code: "nothing_to_undo" },
    });
  });

  it("without an event leaves an arrival alone, which nobody asked for", async () => {
    const { dispatch } = setUp();
    await dispatch("save_place", { name: "First", position });
    const args = { mission_id: mission.id, occurrence_date: "2027-03-01" };
    await dispatch("arrive", args, { source: "gps" });
    expect((await dispatch("undo", {})).ok).toBe(true);
    expect(db.state.places.map(({ name }) => name)).not.toContain("First");
    expect(await dispatch("undo", {})).toMatchObject({
      ok: false,
      error: { code: "nothing_to_undo" },
    });
  });
});

describe("refs", () => {
  const create = (args: object) => ({
    name: "create_mission",
    args: { title: "New", kind: "chore", ...args },
  });

  it("lets a new mission wait for another one of the same request, at a new place", async () => {
    const { dispatchBatch, sent } = setUp();
    const here = {
      name: "save_place",
      args: { ref: "new-1", name: "Here", use_current_location: true },
    };
    const { ok, results } = await dispatchBatch(
      [
        here,
        create({ ref: "new-2", place_id: "new-1" }),
        create({ after: ["new-2", mission.id] }),
      ],
      { source: "text" },
    );
    expect(ok).toBe(true);
    const [place, first, second] = results.map(
      (item) => (item.ok ? item.data : null) as { id: string },
    );
    expect(first).toMatchObject({ place: place.id });
    expect(second).toMatchObject({ after: [first.id, mission.id] });
    expect(JSON.stringify(sent)).not.toMatch(/new-\d|"ref"/);
  });

  it.each([
    {
      why: "nothing made it",
      commands: [create({ after: ["new-1"] })],
      bad: 0,
    },
    {
      why: "it comes later",
      commands: [create({ after: ["new-1"] }), create({ ref: "new-1" })],
      bad: 0,
    },
    {
      why: "it is another kind of thing",
      commands: [create({ ref: "new-1" }), create({ place_id: "new-1" })],
      bad: 1,
    },
    {
      why: "two have the same name",
      commands: [create({ ref: "new-1" }), create({ ref: "new-1" })],
      bad: 1,
    },
  ])("runs nothing when $why", async ({ commands, bad }) => {
    const { dispatchBatch, sent } = setUp();
    const { results } = await dispatchBatch(commands, { source: "text" });
    expect(results.map((item) => !item.ok && item.error.code)).toEqual(
      commands.map((_, index) => (index === bad ? "invalid" : "not_run")),
    );
    expect(sent).toEqual([]);
  });
});

describe("chapters", () => {
  const FESTIVAL = "a0000000-0000-4000-8000-000000000001";
  const title = (id: string) =>
    db.state.missions.find((item) => item.id === id)?.title;
  /** Monday of the sample world, 9:00 there. */
  const onMonday = {
    deriveWorld,
    now: () => new Date("2026-12-28T03:30:00Z"),
  };

  it("holds the missions of the same request, from its first day on", async () => {
    const { dispatchBatch, sent } = setUp();
    const mission = { title: "Dinner", kind: "main", chapter_id: "new-1" };
    const { ok, results } = await dispatchBatch(
      [
        {
          name: "create_chapter",
          args: { ref: "new-1", title: "Trip", starts_on: "2027-03-12" },
        },
        { name: "create_mission", args: mission },
        {
          name: "create_mission",
          args: { ...mission, optional: true, starts_on: "2027-03-13" },
        },
      ],
      { source: "text" },
    );
    expect(ok, JSON.stringify(results)).toBe(true);
    const [chapter] = db.state.chapters;
    const inside = db.state.missions.filter((m) => m.chapter === chapter.id);
    expect(inside.map((m) => [m.starts_on, m.optional])).toEqual([
      ["2027-03-12", false],
      ["2027-03-13", true],
    ]);
    expect(JSON.stringify(sent)).not.toMatch(/new-\d|"ref"/);
  });

  it("what is due before its first day can be done from today on", async () => {
    const { dispatchBatch } = setUp();
    const { ok, results } = await dispatchBatch([
      {
        name: "create_chapter",
        args: { ref: "new-1", title: "Trip", starts_on: "2027-03-12" },
      },
      {
        name: "create_mission",
        args: {
          title: "Book the hotel",
          kind: "chore",
          chapter_id: "new-1",
          due_on: "2027-03-10",
        },
      },
    ]);
    expect(ok, JSON.stringify(results)).toBe(true);
    const booked = db.state.missions.find((m) => m.title === "Book the hotel")!;
    expect(booked.starts_on).toBe("2027-03-02");
  });

  it("in one that has begun, a new mission is for today", async () => {
    db.reset(seed(true));
    const { dispatch } = setUp();
    await dispatch("create_mission", {
      title: "Dinner",
      kind: "main",
      chapter_id: FESTIVAL,
    });
    // In the sample's timezone it is the next day already.
    expect(db.state.missions.at(-1)?.starts_on).toBe("2027-03-02");
  });

  it("moves only what is not finished", async () => {
    db.reset(seed(true));
    const { dispatch, sent } = setUp(onMonday);
    const [string] = db.state.missions.filter((m) => m.chapter === FESTIVAL);
    await dispatch("complete", { mission_id: string.id });
    const result = await dispatch("move_chapter", {
      chapter_id: FESTIVAL,
      days: 1,
    });
    expect(result.ok).toBe(true);
    const { missions } = sent.at(-1)?.body as { missions: string[] };
    expect(missions.map(title).toSorted()).toEqual([
      "Hang lanterns at the jetty",
      "Sketch the fishing nets",
      "Watch the light show",
    ]);
    expect(db.state.chapters[0].starts_on).toBe("2026-12-29");
  });

  it("the AI has to ask before it moves one, and a tap does not", async () => {
    db.reset(seed(true));
    const confirm = vi.fn(() => Promise.resolve(false));
    const { dispatch, sent } = setUp({ ...onMonday, confirm });
    const move = { chapter_id: FESTIVAL, days: 1 };
    expect((await dispatch("move_chapter", move, { source: "text" })).ok).toBe(
      false,
    );
    expect(confirm).toHaveBeenCalledOnce();
    expect(sent).toEqual([]);
    expect((await dispatch("move_chapter", move)).ok).toBe(true);
  });

  it("goes with its missions only when that is asked for", async () => {
    db.reset(seed(true));
    const { dispatch } = setUp();
    const count = db.state.missions.length;
    const kept = await dispatch("delete_chapter", { chapter_id: FESTIVAL });
    expect(db.state.missions).toHaveLength(count);
    await kept.undo?.();
    await dispatch("delete_chapter", {
      chapter_id: FESTIVAL,
      with_missions: true,
    });
    expect(db.state.missions).toHaveLength(count - 4);
    expect(db.state.chapters).toEqual([]);
  });

  it("goes also when one of its missions is gone already", async () => {
    db.reset(seed(true));
    const { dispatch, deps } = setUp();
    await deps.queryClient.ensureQueryData(queries.missions());
    // An agent was faster, and this device has not heard of it.
    const inside = db.state.missions.filter((m) => m.chapter === FESTIVAL);
    db.state.missions = db.state.missions.filter((m) => m !== inside[1]);
    const result = await dispatch("delete_chapter", {
      chapter_id: FESTIVAL,
      with_missions: true,
    });
    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(db.state.missions.some((m) => m.chapter === FESTIVAL)).toBe(false);
    expect(db.state.chapters).toEqual([]);
  });

  it("ticks by text or by ID, and says when there is no such item", async () => {
    db.reset(seed(true));
    const { dispatch, sent } = setUp();
    const [first, , last] = db.state.chapters[0].checklist;
    await dispatch("tick_items", {
      chapter_id: FESTIVAL,
      items: [` ${last.text.toUpperCase()} `, first.id],
    });
    expect(sent.at(-1)?.body).toEqual({
      items: [last.id, first.id],
      ticked_for: "2027-03-02",
    });
    const missing = await dispatch("tick_items", {
      chapter_id: FESTIVAL,
      items: ["An umbrella"],
    });
    expect(missing).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("a tick on a repeating mission is for its turn, or for the next one", async () => {
    const swim = {
      title: "Swim",
      kind: "chore" as const,
      recurrence: { type: "daily" as const },
      checklist: ["Towel"],
    };
    const { dispatch, sent } = setUp(onMonday);
    const made = await dispatch("create_mission", swim);
    const mission_id = made.ok ? made.data.id : "";
    const tick = async () => {
      await dispatch("tick_items", { mission_id, items: ["Towel"] });
      return (sent.at(-1)?.body as { ticked_for: string }).ticked_for;
    };
    expect(await tick()).toBe("2026-12-28");
    await dispatch("complete", { mission_id });
    expect(await tick()).toBe("2026-12-29");
  });

  it.each([
    ["two owners", { mission_id: mission.id, chapter_id: FESTIVAL }],
    ["no owner", {}],
  ])("refuses a tick with %s", async (_, owner) => {
    const { dispatch, sent } = setUp();
    const result = await dispatch("tick_items", { ...owner, items: ["A"] });
    expect(result).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(sent).toEqual([]);
  });

  it("refuses the same thing twice on a list, and a move by nothing", async () => {
    const { dispatch, sent } = setUp();
    for (const result of [
      await dispatch("create_chapter", {
        title: "Trip",
        checklist: ["Socks", "socks "],
      }),
      await dispatch("move_chapter", { chapter_id: FESTIVAL, days: 0 }),
      await dispatch("update_chapter", { chapter_id: FESTIVAL }),
    ])
      expect(result).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(sent).toEqual([]);
  });
});

describe("commands", () => {
  it("fills in today, in the user's own timezone", async () => {
    const { dispatch } = setUp();
    db.state.user.timezone = "Asia/Tokyo";
    const result = await dispatch("create_mission", {
      title: "Post it",
      kind: "chore",
      place_id: place.id,
    });
    expect(result.ok && result.data).toMatchObject({
      starts_on: "2027-03-02",
      place: place.id,
      after: [],
    });
  });

  it("leaves out what was not said when it changes something", async () => {
    const { dispatch, sent } = setUp();
    await dispatch("update_mission", { mission_id: mission.id, title: "New" });
    expect(JSON.parse(JSON.stringify(sent[0].body))).toEqual({ title: "New" });
  });

  it("asks the device only for `use_current_location`", async () => {
    const { dispatch, deps, sent } = setUp();
    await dispatch("save_place", { name: "Pin", position });
    expect(deps.locate).not.toHaveBeenCalled();
    await dispatch("save_place", { name: "Here", use_current_location: true });
    expect(sent[1].body).toMatchObject({
      latitude: 3,
      longitude: 4,
      source: "current_location",
    });
  });

  it("says why when the device will not tell its position", async () => {
    const { dispatch, sent } = setUp({
      locate: () => Promise.reject(new LocationError("denied")),
    });
    expect(
      await dispatch("save_place", {
        name: "Here",
        use_current_location: true,
      }),
    ).toMatchObject({ ok: false, error: { code: "location_denied" } });
    expect(sent).toEqual([]);
  });

  it("searches near the centre of the map, to one decimal, and saves by ID", async () => {
    let near: string | null | undefined;
    server.events.on("request:start", ({ request }) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith("/search_external/"))
        near = url.searchParams.get("near");
    });
    const { dispatch, sent } = setUp({
      searchNear: () => ({ latitude: 9.96789, longitude: 76.04321 }),
    });
    const found = await dispatch("find_place", { query: place.name });
    expect(near).toBe("10.0,76.0");
    const [result] = found.ok ? found.data : [];
    await dispatch("save_place", {
      name: "Saved",
      search_result_id: result.osm_id,
    });
    expect(sent[0].body).toMatchObject({
      name: "Saved",
      source: "osm",
      latitude: result.latitude,
    });

    const noMap = setUp();
    await noMap.dispatch("find_place", { query: place.name });
    expect(near).toBeNull();
    server.events.removeAllListeners();
  });

  it("records the turn that counts now and opens the way there", async () => {
    const target = db.state.missions.find((item) => item.place !== null)!;
    const world = {
      [target.id]: { occurrence_date: "2027-03-02" },
    } as unknown as DerivedWorld;
    const { dispatch, deps } = setUp({ deriveWorld: () => world });
    const result = await dispatch("start_navigation", {
      mission_id: target.id,
    });
    expect(result.ok && result.data.event).toMatchObject({
      verb: "started",
      occurrence_date: "2027-03-02",
    });
    expect(deps.openDirections).toHaveBeenCalledOnce();
    expect(
      await dispatch("complete", {
        mission_id: db.state.missions.find(({ id }) => id !== target.id)!.id,
      }),
    ).toMatchObject({ ok: false, error: { code: "no_occurrence" } });
  });

  it("records an arrival that the position says, for the given turn", async () => {
    const { dispatch, sent, deps } = setUp();
    const args = { mission_id: mission.id, occurrence_date: "2027-03-02" };
    const result = await dispatch("arrive", args, { source: "gps" });
    expect(result.ok && result.data).toMatchObject({
      verb: "arrived",
      source: "gps",
      occurrence_date: "2027-03-02",
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].body).toEqual({
      verb: "arrived",
      occurrence_date: "2027-03-02",
    });
    expect(deps.confirm).not.toHaveBeenCalled();
  });

  it.each(["form", "text", "voice", "suggestion", "map", "agent"] as const)(
    "refuses an arrival from anyone but the position (%s)",
    async (source) => {
      const { dispatch, sent } = setUp();
      const args = { mission_id: mission.id, occurrence_date: "2027-03-02" };
      const result = await dispatch("arrive", args, { source });
      expect(result).toMatchObject({ ok: false, error: { code: "invalid" } });
      expect(sent).toEqual([]);
      expect(events()).toEqual([]);
    },
  );

  it("passes on the server's own sentence", async () => {
    server.use(
      http.patch("*/api/v1/mission/:id/", () =>
        HttpResponse.json(
          {
            errors: [
              { type: "cycle", msg: "These would wait.", loc: ["after"] },
            ],
          },
          { status: 409 },
        ),
      ),
    );
    const { dispatch } = setUp();
    const result = await dispatch("update_mission", {
      mission_id: mission.id,
      after: [mission.id],
    });
    expect(result).toMatchObject({
      ok: false,
      undo: null,
      error: {
        code: "server",
        detail: "These would wait.",
        fields: [{ path: "after", message: "These would wait." }],
      },
    });
  });
});
