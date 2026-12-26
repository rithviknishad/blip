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

const stored = (id: string) =>
  world.api.db.state.missions.find((mission) => mission.id === id);
const titles = () => world.api.db.state.missions.map(({ title }) => title);
const later = (minutes: number) => {
  world.clock.now = new Date(world.clock.now.getTime() + minutes * 60_000);
};

describe("add_missions", () => {
  it("adds several that wait for each other, and one undo takes them back", async () => {
    const added = await agent.ok("add_missions", {
      missions: [
        { ref: "new-1", title: "Buy paint", kind: "chore" },
        {
          ref: "new-2",
          title: "Paint the door",
          kind: "main",
          place_id: place(5),
          after: ["new-1", PARCEL],
          window_start: "15:00",
        },
      ],
    });
    expect(added.done).toBe("Added 2 missions.");
    const [paint, door] = added.missions;
    expect(paint).toMatchObject({
      title: "Buy paint",
      status: "available",
      starts_on: "2026-12-28",
    });
    expect(door).toMatchObject({
      title: "Paint the door",
      status: "locked",
      place: { name: "Community garden" },
      after: [{ id: paint.id }, { id: PARCEL }],
    });
    expect(stored(door.id)?.after).toEqual([paint.id, PARCEL]);

    const undone = await agent.ok("undo", added.undo);
    expect(undone.done).toMatch(
      /^Undone: adding "Paint the door" \(by agent\), /,
    );
    expect(titles()).toHaveLength(8);
  });

  it("adds a roster with its days", async () => {
    const { missions } = await agent.ok("add_missions", {
      missions: [
        {
          title: "Night shift",
          kind: "main",
          recurrence: { type: "roster" },
          days: [
            {
              date: "2026-12-28",
              window_start: "22:00",
              window_end: "06:00",
            },
            { date: "2026-12-29", cancelled: true },
          ],
        },
      ],
    });
    expect(missions[0]).toMatchObject({
      status: "upcoming",
      ends_at: "2026-12-29T06:00",
      next_days: [{ date: "2026-12-28", start: "22:00", end: "06:00" }],
    });
  });

  it("adds nothing when one of them doesn't fit", async () => {
    const fine = { title: "Read", kind: "chore" };
    expect(
      await agent.refused("add_missions", {
        missions: [fine, { ...fine, place_id: place(99) }],
      }),
    ).toBe("Nothing was changed. Number 2: place: There is no such place.");
    expect(titles()).toHaveLength(8);
    // The same call, put right, is a new one.
    await agent.ok("add_missions", { missions: [fine, fine] });
    expect(titles()).toHaveLength(10);
  });

  it.each([
    [{ title: " ", kind: "chore" }, "missions.0.title: Give it a name."],
    [{ title: "Read" }, "missions.0.kind: "],
    [
      { title: "Read", kind: "chore", place_id: "the park" },
      "missions.0.place_id: Use an id that Blip gave you.",
    ],
    [
      { title: "Read", kind: "chore", place: "x" },
      "There is no argument missions.0.place.",
    ],
    [
      { title: "Read", kind: "chore", position: { latitude: 1 } },
      "There is no argument missions.0.position.",
    ],
    [
      { title: "Read", kind: "chore", after: ["new-4"] },
      "after: No earlier command of this request makes a mission called new-4.",
    ],
    [
      { title: "Read", kind: "chore", window_start: "4 PM" },
      "missions.0.window_start: Use a time such as 09:30.",
    ],
    [
      {
        title: "Read",
        kind: "chore",
        starts_on: "2026-12-28",
        due_on: "2026-12-27",
      },
      "missions.0.due_on: The due date is before the start.",
    ],
  ])("refuses %j in one sentence", async (mission, sentence) => {
    const said = await agent.refused("add_missions", { missions: [mission] });
    expect(said).toContain(sentence);
    expect(said).not.toContain("\n");
    expect(world.api.writes).toEqual([]);
  });
});

describe("update_mission", () => {
  it("changes only what was sent", async () => {
    const changed = await agent.ok("update_mission", {
      mission_id: PARCEL,
      window_start: "16:00",
      place_id: null,
    });
    expect(changed.done).toBe('Changed "Post the parcel".');
    expect(changed.missions).toMatchObject([
      { id: PARCEL, status: "available", window_start: "16:00" },
    ]);
    expect(JSON.parse(world.api.writes[0]!.body)).toEqual({
      window_start: "16:00",
      place: null,
    });
    await agent.ok("undo", changed.undo);
    expect(stored(PARCEL)).toMatchObject({
      window_start: null,
      place: place(4),
    });
  });

  it("says no to a loop, and to a mission that is not there", async () => {
    expect(
      await agent.refused("update_mission", {
        mission_id: FERRY,
        after: [STALL],
      }),
    ).toBe("after: These missions would wait for each other.");
    expect(
      await agent.refused("update_mission", {
        mission_id: place(1),
        title: "x",
      }),
    ).toMatch(/^There is no mission with this id/);
    expect(await agent.refused("update_mission", { mission_id: FERRY })).toBe(
      "mission_id: Nothing would change.",
    );
  });
});

describe("set_days", () => {
  it("sets a week", async () => {
    const { done, missions } = await agent.ok("set_days", {
      mission_id: FERRY,
      days: [
        { date: "2026-12-29", window_start: "07:15", window_end: "07:45" },
        { date: "2026-12-30", cancelled: true },
      ],
    });
    expect(done).toBe('Set 2 days of "Catch the ferry".');
    expect(missions[0].next_days.slice(0, 3)).toEqual([
      { date: "2026-12-28", start: "06:40", end: "07:10" },
      { date: "2026-12-29", start: "07:15", end: "07:45" },
      { date: "2026-12-31", start: "08:15", end: null },
    ]);
  });

  it("refuses a mission that happens once", async () => {
    const days = [{ date: "2026-12-29" }];
    expect(
      await agent.refused("set_days", { mission_id: PARCEL, days }),
    ).toMatch(/^Only a repeating mission/);
  });
});

describe("starting, finishing and skipping", () => {
  it("shows what a finished mission unlocks, and undo locks it again", async () => {
    const started = await agent.ok("start_mission", { mission_id: FERRY });
    expect(started).toMatchObject({
      done: 'Started "Catch the ferry".',
      missions: [{ status: "active" }],
    });
    expect((await agent.ok("get_day")).objective).toMatchObject({
      id: FERRY,
      because: "It is started and not finished.",
    });

    later(1);
    const finished = await agent.ok("complete_mission", { mission_id: FERRY });
    expect(finished).toMatchObject({
      missions: [{ id: FERRY, status: "done" }],
      also_changed: [
        {
          id: STALL,
          title: "Open the market stall",
          was: "locked",
          status: "upcoming",
        },
      ],
    });
    const undone = await agent.ok("undo", finished.undo);
    expect(undone).toMatchObject({
      done: 'Undone: finishing "Catch the ferry" (by agent).',
      missions: [{ id: FERRY, status: "active" }],
      also_changed: [{ id: STALL, was: "upcoming", status: "locked" }],
    });
  });

  it("skips, and settles another date", async () => {
    const { missions } = await agent.ok("skip_mission", {
      mission_id: GALLERY,
    });
    expect(missions[0].status).toBe("skipped");
    await agent.ok("skip_mission", {
      mission_id: FERRY,
      occurrence_date: "2026-12-30",
    });
    expect(world.api.db.state.events.at(-1)?.event).toMatchObject({
      verb: "skipped",
      occurrence_date: "2026-12-30",
    });
  });

  it("asks for a date when there is nothing to do today", async () => {
    world.clock.now = new Date("2026-12-29T12:00:00+05:30");
    expect(
      await agent.refused("complete_mission", { mission_id: FERRY }),
    ).toMatch(/occurrence_date\.$/);
  });
});

describe("deleting", () => {
  it("needs the yes of the person", async () => {
    expect(await agent.refused("delete_mission", { mission_id: FERRY })).toBe(
      'Nothing was deleted. Ask the person whether to delete "Catch the ferry", and after a clear yes send confirm: true.',
    );
    expect(
      await agent.refused("delete_place", {
        place_id: place(1),
        confirm: false,
      }),
    ).toMatch(/^Nothing was deleted\..*\(missions there: 1\)/);
    expect(world.api.writes).toEqual([]);
  });

  it("deletes a mission, and undo brings it back", async () => {
    const gone = await agent.ok("delete_mission", {
      mission_id: FERRY,
      confirm: true,
    });
    expect(gone).toMatchObject({
      done: 'Deleted "Catch the ferry".',
      also_changed: [{ id: STALL, was: "locked", status: "upcoming" }],
    });
    expect(stored(FERRY)).toBeUndefined();
    const { done, missions } = await agent.ok("undo", gone.undo);
    expect(done).toBe('Undone: deleting "Catch the ferry" (by agent).');
    expect(missions).toMatchObject([{ id: FERRY, status: "upcoming" }]);
  });

  it("deletes a place, and its missions stay", async () => {
    const { done } = await agent.ok("delete_place", {
      place_id: place(4),
      confirm: true,
    });
    expect(done).toBe(
      'Deleted "Old town post office". Missions that have no place now: 1.',
    );
    expect(stored(PARCEL)?.place).toBeNull();
  });
});

describe("save_place", () => {
  it("saves a result of the search at its position, without telling it", async () => {
    const { results } = await agent.ok("search_places", { query: "gallery" });
    const { places } = await agent.ok("save_place", {
      name: "Art",
      result_id: results[0].result_id,
      opening_rules: [{ days: [6, 7], open: "11:00", close: "16:00" }],
    });
    expect(places).toMatchObject([
      { name: "Art", category: "culture", open_now: false, missions: 0 },
    ]);
    expect(world.api.db.state.places.at(-1)).toMatchObject({
      name: "Art",
      latitude: 9.96664,
      longitude: 76.24303,
      source: "osm",
    });
  });

  it("changes a saved place", async () => {
    const { places } = await agent.ok("save_place", {
      name: "Jetty",
      place_id: place(1),
      aliases: ["boat"],
    });
    expect(places).toMatchObject([{ name: "Jetty", aliases: ["boat"] }]);
  });

  it("never takes a made-up place", async () => {
    const name = "Somewhere";
    for (const [args, sentence] of [
      [{ name }, "Give one of result_id or place_id, and not both."],
      [
        { name, result_id: "node/7" },
        "result_id: Use one that search_places gave you.",
      ],
      [
        { name, position: { latitude: 1, longitude: 2 } },
        "There is no argument position.",
      ],
      [
        { name, use_current_location: true },
        "There is no argument use_current_location.",
      ],
      [
        { name, place_id: FERRY },
        "There is no place with this id. Find it with list_places.",
      ],
      [
        {
          name,
          result_id: Buffer.from('["harbour","node/9"]').toString("base64url"),
        },
        "The map doesn't have this result any more. Call search_places again.",
      ],
    ] as const)
      expect(await agent.refused("save_place", args)).toBe(sentence);
    expect(world.api.writes).toEqual([]);
  });
});

describe("undo", () => {
  it("without an id takes back the last change, and does not go further by itself", async () => {
    await agent.ok("complete_mission", { mission_id: GALLERY });
    later(1);
    await agent.ok("complete_mission", { mission_id: PARCEL });
    later(1);
    expect((await agent.ok("undo")).done).toBe(
      'Undone: finishing "Post the parcel" (by agent).',
    );
    later(1);
    const second = await agent.ok("undo");
    expect(second.changed).toBe(false);
    expect(second.done).toMatch(
      /undone already\. The one before is finishing "See the new gallery"/,
    );
    const [, event_id] = /event_id (\S+)\.$/.exec(second.done) ?? [];
    await agent.ok("undo", { event_id });
    expect(
      (await agent.ok("get_mission", { mission_id: GALLERY })).status,
    ).toBe("locked");
    later(1);
    expect((await agent.ok("undo")).done).toBe("There is nothing to undo.");
  });

  it("says when an id is unknown or was undone", async () => {
    const { undo } = await agent.ok("complete_mission", { mission_id: FERRY });
    await agent.ok("undo", undo);
    expect(await agent.ok("undo", undo)).toMatchObject({
      changed: false,
      done: "This was undone already, so nothing was changed.",
    });
    expect(await agent.refused("undo", { batch_id: FERRY })).toMatch(
      /^There is no change with this batch_id/,
    );
    expect(
      await agent.refused("undo", { batch_id: FERRY, event_id: FERRY }),
    ).toBe("Give batch_id or event_id, and not both.");
  });
});

describe("a repeated call", () => {
  const missions = [
    { ref: "new-1", title: "Buy paint", kind: "chore" },
    { title: "Paint the door", kind: "main", after: ["new-1"] },
  ];

  it("adds nothing twice, also much later in the day of the person", async () => {
    const first = await agent.ok("add_missions", { missions });
    later(9);
    const again = await agent.ok("add_missions", { missions });
    expect(again.done).toMatch(/nothing was done twice\.$/);
    expect(again.missions).toEqual(first.missions);
    expect(again.undo).toEqual(first.undo);
    expect(titles()).toHaveLength(10);
    // After a while it is meant.
    later(10);
    await agent.ok("add_missions", { missions });
    expect(titles()).toHaveLength(12);
  });

  it("twice at the same moment adds once", async () => {
    const other = await world.connect();
    await Promise.all([
      agent.ok("add_missions", { missions }),
      other.ok("add_missions", { missions }),
    ]);
    expect(titles()).toHaveLength(10);
  });

  it("does the rest when the answer was lost in the middle", async () => {
    let writes = 0;
    world.api.intercept = ({ method }) =>
      method === "POST" && ++writes === 2 ? "hang up" : undefined;
    expect(await agent.refused("add_missions", { missions })).toMatch(
      /did not answer\. Try the same call again/,
    );
    expect(titles()).toHaveLength(9);
    world.api.intercept = () => undefined;
    later(1);
    const again = await agent.ok("add_missions", { missions });
    expect(again.missions).toHaveLength(2);
    expect(titles()).toHaveLength(10);
  });

  it("is meant after an undo or a delete", async () => {
    const [door] = [{ title: "Paint the door", kind: "main" }];
    const first = await agent.ok("add_missions", { missions: [door] });
    await agent.ok("undo", first.undo);
    const second = await agent.ok("add_missions", { missions: [door] });
    expect(second.done).toBe('Added "Paint the door".');
    const { id } = second.missions[0];
    await agent.ok("delete_mission", { mission_id: id, confirm: true });
    await agent.ok("add_missions", { missions: [door] });
    expect(titles().filter((title) => title === "Paint the door")).toHaveLength(
      1,
    );
  });

  it.each([
    ["start_mission", { mission_id: FERRY }],
    ["complete_mission", { mission_id: FERRY }],
    ["skip_mission", { mission_id: FERRY }],
    ["update_mission", { mission_id: FERRY, title: "Ferry" }],
    [
      "set_days",
      {
        mission_id: FERRY,
        days: [{ date: "2026-12-29", window_start: "07:15" }],
      },
    ],
  ])("of %s changes nothing", async (tool, args) => {
    expect((await agent.ok(tool, args)).changed).toBe(true);
    const { length } = world.api.writes;
    const again = await agent.ok(tool, args);
    expect(again.changed).toBe(false);
    expect(again.done).toMatch(/already, so nothing was changed\.$/);
    expect(world.api.writes).toHaveLength(length);
  });

  it("changes back and forth when it is meant", async () => {
    for (const window_start of ["16:00", "17:00", "16:00"]) {
      const { changed } = await agent.ok("update_mission", {
        mission_id: PARCEL,
        window_start,
      });
      expect(changed).toBe(true);
      expect(stored(PARCEL)?.window_start).toBe(window_start);
    }
  });

  it("saves a place once", async () => {
    const { results } = await agent.ok("search_places", { query: "gallery" });
    const args = { name: "Art", result_id: results[0].result_id };
    await agent.ok("save_place", args);
    await agent.ok("save_place", args);
    expect(world.api.db.state.places).toHaveLength(8);
  });
});
