/** The map of a city, asked for by its name. */
import { afterEach, beforeEach, expect, it } from "vitest";
import { READ_ONLY_KEY, start, type Agent, type World } from "./setup.ts";

let world: World;
let agent: Agent;
beforeEach(async () => {
  world = await start();
  agent = await world.connect();
});
afterEach(() => world.close());

const areas = () =>
  world.api.db.state.areas.map(({ cell, name }) => [cell, name]);

it("asks with the name alone, and says what was found", async () => {
  const answer = await agent.call("unlock_area", { name: " Spice market " });
  expect(answer.data).toMatchObject({
    changed: true,
    done: 'Asked for the map of "Spice market" (Old town). It is there in a minute or two.',
  });
  // It asks nothing before, and tells the API nothing but the name.
  expect(
    world.api.sent
      .filter(({ path }) => path.includes("/area/"))
      .map(({ method, path, body }) => [method, path, body]),
  ).toEqual([["POST", "/api/v1/area/by_name/", '{"name":"Spice market"}']]);
  expect(areas()).toEqual([
    ["10/728/483", "Harbour city"],
    ["10/729/483", "Spice market"],
  ]);
  // No cell, no file, and not that a part of it was there already.
  expect(answer.text).not.toMatch(/10\/\d|\.pmtiles|latitude|Harbour city/);
  const again = await agent.call("unlock_area", { name: "Spice market" });
  expect(again.data).toEqual(answer.data);
});

it("is not for a key that may only read", async () => {
  const reader = await world.connect(READ_ONLY_KEY);
  expect(await reader.refused("unlock_area", { name: "Spice market" })).toMatch(
    /^This key may only read\./,
  );
  expect(areas()).toHaveLength(1);
});

it("says why there is no map", async () => {
  expect(await agent.refused("unlock_area", { name: "Atlantis" })).toBe(
    "There is no such object.",
  );
  const limit = "This server keeps at most 60 areas. Remove one first.";
  world.api.intercept = ({ path }) =>
    path.includes("by_name")
      ? Response.json(
          { errors: [{ type: "area_limit", msg: limit }] },
          { status: 409 },
        )
      : undefined;
  expect(await agent.refused("unlock_area", { name: "Spice market" })).toBe(
    limit,
  );
  world.api.intercept = ({ path }) =>
    path.includes("by_name") ? "hang up" : undefined;
  expect(await agent.refused("unlock_area", { name: "Spice market" })).toMatch(
    /^Blip's API did not answer\./,
  );
});

it("takes a name, and nothing that could be a cell", async () => {
  expect(await agent.refused("unlock_area", {})).toBe("name is missing.");
  expect(
    await agent.refused("unlock_area", { name: "Rome", cells: ["10/1/2"] }),
  ).toBe("There is no argument cells.");
});
