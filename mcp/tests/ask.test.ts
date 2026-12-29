import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FERRY,
  PARCEL,
  place,
  start,
  type Agent,
  type World,
} from "./setup.ts";

let world: World;
let agent: Agent;
/** What Blip's AI says next. */
let reply: object;
let ai: string;

beforeEach(async () => {
  world = await start();
  agent = await world.connect();
  ai = "ready";
  reply = {};
  world.api.intercept = ({ path }) => {
    if (path.endsWith("ai/status/"))
      return Response.json({
        text: ai,
        stt: "off",
        tts: "off",
        spent_this_month: 0,
        monthly_limit: 10,
      });
    if (!path.endsWith("ai/command/")) return undefined;
    return Response.json({
      commands: [],
      reply: "",
      question: null,
      options: [],
      mission_id: null,
      ...reply,
    });
  };
});
afterEach(() => world.close());

const text = "Parcel after four, and cancel the ferry on Wednesday";
const commands = [
  {
    name: "update_mission",
    args: { mission_id: PARCEL, window_start: "16:00" },
  },
  {
    name: "set_days",
    args: {
      mission_id: FERRY,
      days: [{ date: "2026-12-30", cancelled: true }],
    },
  },
];
const changes = () =>
  world.api.writes.filter(({ path }) => !path.includes("/ai/"));

it("says what it would do, and changes nothing", async () => {
  reply = { commands, reply: "Done." };
  const plan = await agent.ok("ask_blip", { text });
  expect(plan).toMatchObject({
    changed: false,
    would_do: [
      { tool: "update_mission", args: commands[0]!.args },
      { tool: "set_days", args: commands[1]!.args },
    ],
  });
  expect(plan.says).toBeUndefined();
  expect(changes()).toEqual([]);

  const asked = world.api.writes[0]!;
  const body = JSON.parse(asked.body);
  expect(body).toMatchObject({ text, earlier: [], source: "text" });
  expect(body.snapshot.missions).toHaveLength(8);
  expect(asked.body).not.toMatch(/latitude|notes/);
});

it("plans calls that the tools here take as they stand", async () => {
  reply = {
    commands: [
      {
        name: "create_mission",
        args: { ref: "new-1", title: "Buy paint", kind: "chore" },
      },
      ...commands,
      {
        name: "create_mission",
        args: { title: "Paint the door", kind: "main", after: ["new-1"] },
      },
    ],
    reply: "Done.",
  };
  const { would_do, next } = await agent.ok("ask_blip", { text });
  expect(would_do.map(({ tool }: { tool: string }) => tool)).toEqual([
    "add_missions",
    "update_mission",
    "set_days",
  ]);
  expect(next).toMatch(/plans again, so it can do something else than this/);
  for (const { tool, args } of would_do)
    expect((await agent.ok(tool, args)).changed).toBe(true);
  const titles = world.api.db.state.missions.map(({ title }) => title);
  expect(titles).toContain("Paint the door");
});

it("says what only the app can do, and where a new id goes", async () => {
  reply = {
    commands: [
      {
        name: "save_place",
        args: { ref: "new-1", name: "Here", use_current_location: true },
      },
      {
        name: "update_mission",
        args: { mission_id: PARCEL, place_id: "new-1" },
      },
    ],
  };
  const { would_do, next } = await agent.ok("ask_blip", { text });
  expect(would_do[0].problem).toMatch(/^Only the app on the phone knows/);
  expect(would_do[1].problem).toBeUndefined();
  expect(next).toMatch(/put the id that the call before it returned\.$/);
});

it("says what is left when an answer was lost in the middle", async () => {
  reply = { commands, reply: "Done." };
  const ai = world.api.intercept;
  world.api.intercept = (sent) =>
    sent.path.endsWith("/set_days/") ? "hang up" : ai(sent);
  const said = await agent.ok("ask_blip", { text, run: true });
  expect(said).toMatchObject({
    changed: "unknown",
    done: "Blip's API stopped answering, so a part of this plan may be done, or all of it.",
    would_do: [{ tool: "update_mission" }, { tool: "set_days" }],
  });
  expect(said.next).toMatch(/^Look with get_history what is done/);
  expect(said.next).toMatch(/Don't send this to ask_blip again\.$/);
  // What was done is there, and a repeat of its call changes nothing.
  const [first] = said.would_do;
  expect((await agent.ok(first.tool, first.args)).changed).toBe(false);
});

it("does it with run, as one change of the agent", async () => {
  reply = { commands, reply: "Parcel after 4 PM. No ferry on Wednesday." };
  const done = await agent.ok("ask_blip", { text, run: true });
  expect(done).toMatchObject({
    done: "Did 2 changes.",
    says: "Parcel after 4 PM. No ferry on Wednesday.",
    missions: [{ id: PARCEL, window_start: "16:00" }, { id: FERRY }],
  });
  expect(changes().map(({ headers }) => headers["blip-source"])).toEqual([
    "agent",
    "agent",
  ]);
  expect((await agent.ok("undo", done.undo)).missions).toHaveLength(2);
});

it("does not run the same words twice, even when the AI would plan it differently", async () => {
  reply = { commands, reply: "Done." };
  const first = await agent.ok("ask_blip", { text, run: true });
  reply = { commands: commands.slice(1), reply: "Done." };
  const { length } = world.api.writes;
  const again = await agent.ok("ask_blip", { text, run: true });
  expect(again.done).toMatch(/run already/);
  expect(again.undo).toEqual(first.undo);
  expect(again.missions).toEqual(first.missions);
  expect(world.api.writes).toHaveLength(length);
});

it("passes a question on to the person", async () => {
  reply = {
    question: "Which parcel?",
    options: ["The big one"],
    commands: [{ name: "find_place", args: { query: "post office" } }],
  };
  const asked = await agent.ok("ask_blip", { text, run: true });
  expect(asked).toMatchObject({
    changed: false,
    question: "Which parcel?",
    options: ["The big one"],
    look_first: [{ tool: "search_places", args: { query: "post office" } }],
  });
  const earlier = [{ text, question: "Which parcel?" }];
  reply = { reply: "Nothing to do." };
  expect(
    await agent.ok("ask_blip", { text: "The big one", earlier }),
  ).toMatchObject({ changed: false, says: "Nothing to do." });
  expect(JSON.parse(world.api.writes.at(-1)!.body).earlier).toEqual(earlier);
});

it("never deletes, never takes a position, and never does half", async () => {
  const [fine] = commands;
  for (const [command, sentence] of [
    [
      {
        name: "complete",
        args: { mission_id: FERRY, occurrence_date: "2026-12-29" },
      },
      /^Nothing was changed\. Number 2: "Catch the ferry" does not happen/,
    ],
    [
      { name: "delete_mission", args: { mission_id: FERRY } },
      /^Nothing was changed\..*use delete_mission/,
    ],
    [
      {
        name: "save_place",
        args: {
          name: "Here",
          position: { latitude: 1, longitude: 2, source: "pin" },
        },
      },
      /^There is no argument position\./,
    ],
    [
      {
        name: "save_place",
        args: { name: "Here", use_current_location: true },
      },
      /Only the app on the phone knows/,
    ],
  ] as const) {
    reply = { commands: [fine, command] };
    expect(await agent.refused("ask_blip", { text, run: true })).toMatch(
      sentence,
    );
    const parcel = world.api.db.state.missions.find(({ id }) => id === PARCEL);
    expect(parcel?.window_start).toBeNull();
  }
});

it("can't look around the person, and says who can", async () => {
  const nearby = { what: "food places", kinds: ["restaurant"], words: [] };
  for (const run of [false, true]) {
    reply = { commands: [], reply: "", nearby };
    const { changed, not_here } = await agent.ok("ask_blip", { text, run });
    expect(changed).toBe(false);
    expect(not_here).toMatch(/nobody else can see where that is/);
  }
});

it("leaves what a key may not change on the map to the app, and says so", async () => {
  const [fine] = commands;
  const APP = /^Only the app does this with a part of the map\./;
  // The ground around a saved place would say roughly where it is.
  const around = { name: "unlock_area", args: { place_id: place(2) } };

  reply = { commands: [around], reply: "It is on its way." };
  const alone = await agent.ok("ask_blip", { text });
  expect(alone.changed).toBe(false);
  expect(alone.not_here).toMatch(APP);
  expect(alone.says).toBeUndefined();
  expect(alone.would_do).toBeUndefined();

  reply = { commands: [fine, around], reply: "It is on its way." };
  const plan = await agent.ok("ask_blip", { text });
  expect(plan.not_here).toMatch(APP);
  expect(plan.would_do).toEqual([{ tool: "update_mission", args: fine!.args }]);

  for (const command of [
    around,
    { name: "remove_area", args: { area_name: "Lisbon" } },
    { name: "set_home_area", args: { area_name: "Lisbon" } },
  ]) {
    reply = { commands: [fine, command] };
    expect(await agent.refused("ask_blip", { text, run: true })).toMatch(
      /^Nothing was changed\. Only the app/,
    );
  }
  expect(changes()).toEqual([]);
});

describe("the map of a city", () => {
  // The fake API has no cities, only what the sample world calls its places.
  const map = (place_name: string) => ({
    name: "unlock_area",
    args: { place_name },
  });
  const [fine] = commands;
  const areas = () => world.api.db.state.areas.map(({ name }) => name);

  it("is planned as a call of its tool, with the rest", async () => {
    reply = { commands: [fine, map("Spice market")], reply: "On its way." };
    const { would_do, not_here } = await agent.ok("ask_blip", { text });
    expect(not_here).toBeUndefined();
    expect(would_do).toEqual([
      { tool: "update_mission", args: fine!.args },
      { tool: "unlock_area", args: { name: "Spice market" } },
    ]);
    expect(changes()).toEqual([]);
    const { done } = await agent.ok("unlock_area", would_do[1].args);
    expect(done).toContain('"Spice market"');
  });

  it("comes after the rest, which stands when there is none", async () => {
    reply = {
      commands: [fine, map("Atlantis"), map("Spice market")],
      reply: "On its way.",
    };
    const done = await agent.ok("ask_blip", { text, run: true });
    expect(done).toMatchObject({ changed: true, done: "Did 1 change." });
    expect(done.undo.batch_id).toBeTypeOf("string");
    expect(done.maps).toEqual([
      expect.stringMatching(/^No map of "Atlantis": /),
      expect.stringMatching(/^Asked for the map of "Spice market"/),
    ]);
    expect(areas()).toEqual(["Harbour city", "Spice market"]);
  });

  it("can be all that was asked for", async () => {
    reply = { commands: [map("Spice market")], reply: "On its way." };
    const done = await agent.ok("ask_blip", { text, run: true });
    expect(done).toMatchObject({ changed: true, says: "On its way." });
    reply = { commands: [map("Atlantis")], reply: "On its way." };
    const none = await agent.ok("ask_blip", { text, run: true });
    expect(none.changed).toBe(false);
  });
});

it("never takes back a change by itself", async () => {
  const event = await world.api.person(
    "POST",
    "mission/",
    { title: "Call the bank", kind: "chore", starts_on: "2026-12-28" },
    { at: world.clock.now },
  );
  reply = { commands: [commands[0], { name: "undo", args: {} }] };
  expect(await agent.refused("ask_blip", { text, run: true })).toBe(
    "Nothing was changed. This takes something back: call undo, which says first what would be lost.",
  );
  expect(changes()).toEqual([]);
  const { would_do } = await agent.ok("ask_blip", { text });
  expect(would_do[1]).toEqual({ tool: "undo", args: {} });
  const { done } = await agent.ok("undo", would_do[1].args);
  expect(done).toContain(`call undo with event_id ${event.id}`);
});

it("says when the AI is off, has no budget left or has failed", async () => {
  ai = "off";
  expect(await agent.refused("ask_blip", { text })).toMatch(
    /^Blip's own AI is off on this installation\..*other tools/,
  );
  ai = "limit_reached";
  expect(await agent.refused("ask_blip", { text })).toMatch(/budget/);
  expect(world.api.writes).toEqual([]);
  ai = "ready";
  reply = { commands: [{ name: "launch", args: {} }] };
  expect(await agent.refused("ask_blip", { text })).toMatch(/no answer/);
});
