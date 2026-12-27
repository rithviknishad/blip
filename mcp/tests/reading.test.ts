import { plainNext } from "@/ai/plainNext";
import type { EventRead } from "@/types/event/event";
import type { MissionRead } from "@/types/mission/mission";
import type { PlaceRead } from "@/types/place/place";
import { joinWorld } from "@/world/joinWorld";
import engineCases from "@contracts/engine-cases.json";
import sampleWorld from "@contracts/sample-world.json";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FERRY,
  GALLERY,
  PARCEL,
  place,
  STALL,
  start,
  type Agent,
  type World,
} from "./setup.ts";

let world: World;
let agent: Agent;
beforeEach(async () => {
  world = await start();
  agent = await world.connect();
});
afterEach(() => world.close());

interface Row {
  id: string;
  title: string;
  status: string;
}

/** What the app makes of the same data at the same moment. */
function worldOfTheApp() {
  const { missions, chapters, places, events, user } = world.api.db.state;
  return {
    ready: true,
    failed: false,
    ...joinWorld({
      missions,
      chapters,
      places,
      events: events.map(({ event }) => event),
      now: world.clock.now,
      timezone: user.timezone,
      position: null,
    }),
  };
}

const statusesIn = (rows: Row[]) =>
  Object.fromEntries(rows.map(({ id, status }) => [id, status]));

describe("get_day", () => {
  it.each([
    "2026-12-28T06:20",
    "2026-12-28T06:45",
    "2026-12-28T10:30",
    "2026-12-29T00:30",
    "2026-12-30T14:10",
    "2027-01-01T23:00",
  ])("agrees with the app at %s", async (at) => {
    world.clock.now = new Date(`${at}:00+05:30`);
    const day = await agent.ok("get_day");
    expect(day.now).toBe(at);
    expect(day.timezone).toBe("Asia/Kolkata");
    const appWorld = worldOfTheApp();
    expect(day.objective.id).toBe(plainNext(appWorld)?.id);
    const app = Object.fromEntries(
      appWorld.missions.map(({ id, derived }) => [id, derived.status]),
    );
    const rows = Object.entries(day.today as Record<string, Row[]>).flatMap(
      ([status, missions]) => {
        for (const mission of missions) expect(mission.status).toBe(status);
        return missions;
      },
    );
    const today = Object.entries(app).filter(([, s]) => s !== "dormant");
    expect(statusesIn(rows)).toEqual(Object.fromEntries(today));
    expect(day.other_missions).toBe(8 - rows.length);

    const { results, total } = await agent.ok("list_missions");
    expect(total).toBe(8);
    expect(statusesIn(results)).toEqual(app);
  });

  it("gives the reasons in the words of the app", async () => {
    const { objective, today } = await agent.ok("get_day");
    expect(objective).toEqual({
      id: FERRY,
      title: "Catch the ferry",
      status: "upcoming",
      why: "Starts 6:40 AM",
      because: "It is a main mission and starts within 2 hours.",
    });
    expect(Object.keys(today)).toEqual(["available", "upcoming", "locked"]);
    expect(today.locked).toMatchObject([
      { id: PARCEL, why: "Old town post office opens 10:00 AM" },
      { id: GALLERY, why: "Harbour gallery opens tomorrow, 10:00 AM" },
      {
        id: STALL,
        why: 'Finish "Catch the ferry" first',
        waiting_for: [{ id: FERRY, title: "Catch the ferry" }],
      },
    ]);
  });

  it("shows a full day whole", async () => {
    const [, , , parcel] = world.api.db.state.missions;
    world.api.db.state.missions = Array.from({ length: 75 }, (_, index) => ({
      ...parcel!,
      place: null,
      starts_on: "2026-12-2" + (index % 10),
      due_on: null,
      id: `20000000-0000-4000-8000-${String(1000 + index)}00000000`,
    }));
    const day = await agent.ok("get_day");
    // Those of the 29th are for another day.
    expect(day.today.available).toHaveLength(68);
    expect(day.other_missions).toBe(7);
    const { total } = await agent.ok("list_missions", { status: "available" });
    expect(total).toBe(68);
  });

  it("says so when there is nothing to do", async () => {
    world.api.db.state.missions = [];
    const day = await agent.ok("get_day");
    expect(day).toMatchObject({
      objective: null,
      today: {},
      other_missions: 0,
    });
  });
});

describe("the cases of the engine", () => {
  const idsOf = (rows: { key: string; id: string }[]) =>
    new Map(rows.map(({ key, id }) => [key, id]));
  const missionIds = idsOf(sampleWorld.missions);
  const placeIds = idsOf(sampleWorld.places);

  it("come out the same through the server", async () => {
    const base = structuredClone(world.api.db.state);
    for (const given of engineCases.cases) {
      const state = structuredClone(base);
      for (const [key, patch] of Object.entries(given.mission_patches)) {
        const row = state.missions.find(({ id }) => id === missionIds.get(key));
        const { place, after, ...fields } = patch as Partial<MissionRead>;
        Object.assign(row!, fields, {
          ...(place !== undefined && {
            place: placeIds.get(place ?? "") ?? null,
          }),
          ...(after && { after: after.map((id) => missionIds.get(id)) }),
        });
      }
      for (const [key, patch] of Object.entries(given.place_patches)) {
        const row = state.places.find(({ id }) => id === placeIds.get(key));
        Object.assign(row!, patch as Partial<PlaceRead>);
      }
      state.events = (given.events as Partial<EventRead>[]).map(
        (event, index) => ({
          event: {
            place: null,
            occurrence_date: null,
            source: "form",
            batch_id: null,
            reverts: null,
            command_id: `c${index}`,
            created_date: event.occurred_at!,
            ...event,
            mission: missionIds.get(event.mission ?? "") ?? null,
          } as EventRead,
          before: {},
          response: { status: 200, body: null },
        }),
      );
      state.user.timezone = given.timezone;
      world.api.db.reset(state);
      world.clock.now = new Date(given.now);
      const id = missionIds.get(given.mission)!;
      const { results } = await agent.ok("list_missions");
      const row = (results as Row[]).find((mission) => mission.id === id);
      expect(row?.status, `case ${given.id}: ${given.title}`).toBe(
        given.expect.status,
      );
    }
    expect(engineCases.cases.length).toBeGreaterThan(70);
  }, 60_000);
});

describe("lists", () => {
  it("filters missions, and reads on in a long list", async () => {
    const chores = await agent.ok("list_missions", { kind: "chore" });
    expect(chores.total).toBe(3);
    const locked = await agent.ok("list_missions", { status: "locked" });
    expect(locked.total).toBe(3);
    const found = await agent.ok("list_missions", { text: "PARCEL" });
    expect(found.results.map(({ id }: Row) => id)).toEqual([PARCEL]);

    const { missions } = world.api.db.state;
    const parcel = missions.find(({ id }) => id === PARCEL)!;
    world.api.db.state.missions = Array.from({ length: 120 }, (_, index) => ({
      ...parcel,
      id: `20000000-0000-4000-8000-${String(1000 + index)}00000000`,
    }));
    const seen = new Set<string>();
    let offset: number | undefined = 0;
    while (offset !== undefined) {
      const page: { results: Row[]; next_offset?: number } = await agent.ok(
        "list_missions",
        { offset },
      );
      page.results.forEach(({ id }) => seen.add(id));
      offset = page.next_offset;
    }
    expect(seen.size).toBe(120);
  });

  it("shows one mission with its links and days", async () => {
    const ferry = await agent.ok("get_mission", { mission_id: FERRY });
    expect(ferry).toMatchObject({
      recurrence: { type: "roster" },
      starts_on: "2026-12-26",
      unlocks: [{ id: STALL, status: "locked" }],
      place: { id: place(1), name: "Harbour ferry jetty" },
    });
    expect(ferry.next_days).toHaveLength(4);
    const stall = await agent.ok("get_mission", { mission_id: STALL });
    expect(stall.after).toEqual([
      { id: FERRY, title: "Catch the ferry", status: "upcoming" },
    ]);
    expect(
      await agent.refused("get_mission", { mission_id: place(1) }),
    ).toMatch(/^There is no mission with this id\. Find it with list_missions/);
  });

  it("shows places by any of their names, with their hours", async () => {
    const { results } = await agent.ok("list_places", { text: "stall" });
    expect(results).toEqual([
      {
        id: place(2),
        name: "Spice market",
        aliases: ["market", "stall"],
        category: "work",
        opening_rules: [
          { days: [1, 2, 3, 4, 5, 6], open: "08:00", close: "18:00" },
        ],
        open_now: false,
        missions: 1,
      },
    ]);
  });

  it("searches the map, near the places of the person", async () => {
    const { results } = await agent.ok("search_places", { query: "harbour" });
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({
      result_id: expect.any(String),
      name: "Harbour ferry jetty",
      address: "Old town",
      category: "transport",
    });
    const search = world.api.sent.find(({ path }) => path.includes("search_"));
    // The API works out where to look. This server never knows a position.
    expect(search?.path).toMatch(/\?q=harbour$/);
    expect(await agent.refused("search_places", { query: "a" })).toBe(
      "query: Type at least 2 letters.",
    );
  });

  it("tells the history, without where the person was", async () => {
    await agent.ok("start_mission", { mission_id: FERRY });
    const { db } = world.api;
    db.addEvent(
      {
        command_id: crypto.randomUUID(),
        batch_id: null,
        source: "gps",
        occurred_at: "2026-12-28T00:55:00Z",
      },
      "arrived",
      { mission: FERRY, occurrence_date: "2026-12-28" },
    );
    const history = await agent.ok("get_history");
    expect(history).toMatchObject({
      total: 1,
      results: [
        {
          at: "2026-12-28T06:20",
          what: "started",
          mission: { id: FERRY, title: "Catch the ferry" },
          for_date: "2026-12-28",
          by: "agent",
          batch_id: expect.any(String),
        },
      ],
    });
    expect(JSON.stringify(history)).not.toContain("arrived");
    const other = await agent.ok("get_history", { mission_id: STALL });
    expect(other.total).toBe(0);
  });
});

it("no answer of any tool holds a position or a note", async () => {
  const { state } = world.api.db;
  for (const item of [...state.missions, ...state.places])
    item.notes = "SECRET door code";
  const said: string[] = [];
  const ask = async (tool: string, args: object = {}) => {
    const answer = await agent.call(tool, args);
    said.push(answer.text, JSON.stringify(answer.data ?? null));
    return answer.data;
  };
  await ask("get_day");
  await ask("list_missions");
  for (const { id } of [...state.missions])
    await ask("get_mission", { mission_id: id });
  await ask("list_places");
  const { results } = await ask("search_places", { query: "market" });
  const saved = await ask("save_place", {
    name: "Bakery",
    result_id: results[0].result_id,
  });
  const [bakery] = saved.places;
  await ask("save_place", { name: "Old bakery", place_id: bakery.id });
  await ask("add_missions", {
    missions: [{ title: "Bread", kind: "chore", place_id: bakery.id }],
  });
  await ask("update_mission", { mission_id: PARCEL, window_start: "16:00" });
  await ask("set_days", {
    mission_id: FERRY,
    days: [{ date: "2026-12-29", cancelled: true }, { date: "2027-01-02" }],
  });
  for (const tool of ["start_mission", "complete_mission", "skip_mission"])
    await ask(tool, { mission_id: FERRY });
  await ask("ask_blip", { text: "Buy bread" });
  await ask("ask_blip", { text: "Buy bread", run: true });
  await ask("delete_mission", { mission_id: PARCEL });
  await ask("delete_mission", { mission_id: PARCEL, confirm: true });
  await ask("delete_place", { place_id: bakery.id, confirm: true });
  await ask("undo");
  await ask("get_history");
  await ask("get_mission", { mission_id: "9.98388" });
  expect(said.length).toBeGreaterThan(50);

  const text = said.join("\n");
  const { position, places } = sampleWorld;
  for (const spot of [position, ...places])
    for (const value of [spot.latitude, spot.longitude])
      // Also rounded: 9.98, 10.0 and 76.3 say where someone lives too.
      for (const digits of [1, 2, 3, 4, 5])
        expect(text).not.toContain(value.toFixed(digits));
  expect(text).not.toMatch(/latitude|longitude|maps\/dir|SECRET/);
  expect(text).toContain('"has_notes":true');
});
