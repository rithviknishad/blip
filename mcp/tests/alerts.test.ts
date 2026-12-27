/** What an agent changes, the phone tells. */
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  FERRY,
  mission,
  READ_ONLY_KEY,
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

/** The alerts of today that the API has now, with the time to send them. */
const today = () =>
  world.api.db.state.alertPlan
    .filter(({ occurrence_date }) => occurrence_date === "2026-12-28")
    .map(({ mission_id, kind, at }) => [mission_id, kind, at.slice(11, 16)]);

const FERRY_AT_6_40 = [FERRY, "starts", "00:55"];
const STALL_AT_9 = [STALL, "starts", "03:15"];
const day = { date: "2026-12-28", window_start: "08:00", window_end: "08:30" };

it("a changed time changes the plan, and an undo puts it back", async () => {
  const done = await agent.ok("set_days", { mission_id: FERRY, days: [day] });
  expect(today()).toEqual([[FERRY, "starts", "02:15"], STALL_AT_9]);
  await agent.ok("undo", { batch_id: done.undo.batch_id });
  expect(today()).toEqual([FERRY_AT_6_40, STALL_AT_9]);
});

it("a finished mission is out, and a new one is in", async () => {
  await agent.ok("complete_mission", { mission_id: FERRY });
  expect(today()).toEqual([STALL_AT_9]);
  const added = await agent.ok("add_missions", {
    missions: [{ title: "Meet Ann", kind: "main", window_start: "10:00" }],
  });
  expect(today()).toEqual([
    STALL_AT_9,
    [added.missions[0].id, "starts", "04:15"],
  ]);
});

it("what an agent unlocks is told at once, when it does not stay open for long", async () => {
  const [ferry, stall] = world.api.db.state.missions;
  // The ferry has no end today, so the stall waits for the word that it is done.
  ferry!.overrides = [{ ...day, window_end: null }].map((item) => ({
    ...item,
    cancelled: false,
  }));
  stall!.window_end = "11:00";
  world.clock.now = new Date("2026-12-28T10:00:00+05:30");
  await agent.ok("complete_mission", { mission_id: FERRY });
  expect(today()).toEqual([[STALL, "opens", "04:30"]]);
});

it("follows the settings of the person, which a key can't read", async () => {
  Object.assign(world.api.db.state.alertSettings, { minutes_before: 5 });
  await agent.ok("skip_mission", { mission_id: STALL });
  expect(world.api.plans).toHaveLength(2);
  expect(today()).toEqual([[FERRY, "starts", "01:05"]]);
  expect(world.api.sent.map(({ path }) => path)).not.toContain(
    "/api/v1/alert/settings/",
  );
});

it("one plan is enough with the settings of a new account", async () => {
  await agent.ok("skip_mission", { mission_id: STALL });
  expect(world.api.plans).toHaveLength(1);
});

it("a call that was taken back halfway leaves the plan as it was", async () => {
  await agent.ok("complete_mission", { mission_id: mission(8) });
  const before = today();
  world.api.intercept = ({ method, path }) =>
    method === "POST" && path.endsWith("/set_days/")
      ? Response.json({ errors: [{ type: "x", msg: "No." }] }, { status: 400 })
      : undefined;
  await agent.refused("add_missions", {
    missions: [
      { title: "Meet Ann", kind: "main", window_start: "10:00" },
      {
        title: "Swim",
        kind: "main",
        recurrence: { type: "roster" },
        days: [day],
      },
    ],
  });
  expect(world.api.plans).toHaveLength(2);
  expect(today()).toEqual(before);
});

it("a plan that fails does not fail the change", async () => {
  for (const answer of [
    "hang up",
    Response.json({}, { status: 500 }),
  ] as const) {
    world.api.intercept = ({ method }) =>
      method === "PUT" ? answer : undefined;
    await agent.ok("update_mission", {
      mission_id: FERRY,
      title: String(answer),
    });
  }
  expect(world.api.db.state.missions[0]!.title).toBe("[object Response]");
});

it("reading changes no plan, and neither does a key that may only read", async () => {
  await agent.ok("get_day");
  await agent.ok("get_history");
  const reader = await world.connect(READ_ONLY_KEY);
  await reader.refused("complete_mission", { mission_id: FERRY });
  expect(world.api.plans).toEqual([]);
});
