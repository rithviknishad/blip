import {
  aiCommandSchemas,
  COMMAND_NAMES,
  commandSchemas,
  type CommandName,
} from "@/commands/schemas";
import { describe, expect, it } from "vitest";
import { z } from "zod";

const id = "20000000-0000-4000-8000-000000000001";
const position = { latitude: 1, longitude: 2, source: "pin" };

const problems = (name: CommandName, args: unknown) =>
  commandSchemas[name]
    .safeParse(args)
    .error?.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);

describe("command schemas", () => {
  it.each([
    ["create_mission", { title: " Post it ", kind: "chore" }],
    [
      "create_mission",
      {
        title: "Shift",
        kind: "main",
        recurrence: { type: "roster" },
        days: [
          { date: "2027-01-01", window_start: "21:30", window_end: "00:15" },
        ],
      },
    ],
    ["update_mission", { mission_id: id, due_on: null }],
    ["save_place", { name: "Here", use_current_location: true }],
    ["save_place", { name: "Found", search_result_id: "node/1" }],
    ["save_place", { name: "Pin", position }],
    ["save_place", { name: "Moved", place_id: id, position }],
    ["unlock_area", { place_name: "Lisbon" }],
    ["unlock_area", { place_id: id }],
    ["unlock_area", { search_result_id: "node/1" }],
    ["unlock_area", { cells: ["10/0/0", "10/1023/1023"], place_name: "A" }],
    ["remove_area", { area_name: "Lisbon" }],
    ["set_home_area", { area_id: id, area_name: "Lisbon" }],
    ["undo", {}],
  ] as const)("accepts %s %o", (name, args) => {
    expect(problems(name, args)).toBeUndefined();
  });

  it.each([
    ["create_mission", { title: "", kind: "chore" }, /title: .*title_required/],
    [
      "create_mission",
      { title: "x".repeat(121), kind: "chore" },
      /title: .*title_long/,
    ],
    [
      "create_mission",
      { title: "A", kind: "chore", ends_on: "2027-01-01" },
      /ends_on: .*ends_on_once/,
    ],
    [
      "create_mission",
      {
        title: "A",
        kind: "chore",
        recurrence: { type: "daily" },
        due_on: "2027-01-01",
      },
      /due_on: .*due_on_repeating/,
    ],
    [
      "create_mission",
      {
        title: "A",
        kind: "chore",
        starts_on: "2027-01-02",
        due_on: "2027-01-01",
      },
      /due_on: .*due_on_early/,
    ],
    [
      "update_mission",
      { mission_id: id, starts_on: "2027-01-02", ends_on: "2027-01-01" },
      /ends_on: .*ends_on_early/,
    ],
    ["update_mission", { mission_id: id }, /nothing_to_change/],
    [
      "set_days",
      {
        mission_id: id,
        days: [{ date: "2027-01-01" }, { date: "2027-01-01" }],
      },
      /days: .*days_repeated/,
    ],
    ["set_days", { mission_id: id, days: [] }, /days: .*days_required/],
    ["save_place", { name: "Nowhere" }, /position: .*position_required/],
    [
      "save_place",
      { name: "Two", use_current_location: true, search_result_id: "node/1" },
      /position: .*position_conflict/,
    ],
    ["unlock_area", {}, /place_name: .*which/],
    ["unlock_area", { place_name: "A", place_id: id }, /which/],
    ["unlock_area", { cells: ["10/1/2"], place_id: id }, /which/],
    ["unlock_area", { cells: ["10/1024/1"] }, /cells\.0/],
    ["unlock_area", { cells: ["9/1/1"] }, /cells\.0/],
    ["unlock_area", { cells: [] }, /cells/],
    [
      "unlock_area",
      { cells: ["10/1/1", "10/1/2", "10/1/3", "10/1/4", "10/1/5"] },
      /cells/,
    ],
    ["remove_area", {}, /area_name: .*which/],
    ["set_home_area", {}, /area_name: .*which/],
    ["complete", { mission_id: "the ferry" }, /mission_id: .*validation.id/],
    ["complete", { mission_id: id, when: "now" }, /when/],
  ] as const)("refuses %s %o", (name, args, message) => {
    expect(problems(name, args)?.join("\n")).toMatch(message);
  });

  it("fills in the defaults of the contract", () => {
    const { recurrence, days } = commandSchemas.create_mission.parse({
      title: "Garden",
      kind: "chore",
      recurrence: { type: "daily" },
      days: [{ date: "2027-01-01" }],
    });
    expect(recurrence).toEqual({ type: "daily", every: 1 });
    expect(days).toEqual([
      {
        date: "2027-01-01",
        window_start: null,
        window_end: null,
        cancelled: false,
      },
    ]);
  });
});

describe("the schemas for the AI", () => {
  it("leave out exactly the fields marked `ai: false`", () => {
    const hidden = COMMAND_NAMES.flatMap((name) =>
      Object.keys(commandSchemas[name].shape)
        .filter((field) => !(field in aiCommandSchemas[name].shape))
        .map((field) => `${name}.${field}`),
    );
    expect(hidden).toEqual([
      "save_place.position",
      "unlock_area.cells",
      "remove_area.area_id",
      "set_home_area.area_id",
    ]);
  });

  it("leave out the command that only the position may send", () => {
    expect(Object.keys(commandSchemas)).toContain("arrive");
    expect(Object.keys(aiCommandSchemas)).not.toContain("arrive");
    expect(COMMAND_NAMES).not.toContain("arrive");
  });

  it("keep the checks and the description", () => {
    const save = aiCommandSchemas.save_place;
    expect(save.description).toBe(commandSchemas.save_place.description);
    expect(save.safeParse({ name: "Nowhere" }).success).toBe(false);
    expect(save.safeParse({ name: "Pin", position }).success).toBe(false);
  });

  it("describe every command and every argument", () => {
    for (const name of COMMAND_NAMES) {
      const schema = z.toJSONSchema(aiCommandSchemas[name], { io: "input" });
      expect(schema.description, name).toBeTruthy();
      for (const [field, value] of Object.entries(schema.properties ?? {}))
        if (!["kind", "status"].includes(field))
          expect(value, `${name}.${field}`).toHaveProperty("description");
    }
  });
});
