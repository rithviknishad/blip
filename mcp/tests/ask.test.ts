import { afterEach, beforeEach, expect, it } from "vitest";
import { FERRY, PARCEL, start, type Agent, type World } from "./setup.ts";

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
