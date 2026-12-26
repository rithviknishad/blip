import { commandsNeedingYes } from "@/commands/policy";
import type { ValidCommand } from "@/commands/schemas";
import { describe, expect, it } from "vitest";

const update = (mission_id: string): ValidCommand => ({
  name: "update_mission",
  args: { mission_id, title: "New" },
});
const setDays = (mission_id: string): ValidCommand => ({
  name: "set_days",
  args: {
    mission_id,
    days: [
      {
        date: "2026-12-28",
        window_start: "07:10",
        window_end: null,
        cancelled: false,
      },
    ],
  },
});
const remove: ValidCommand = {
  name: "delete_mission",
  args: { mission_id: "a" },
};
const save: ValidCommand = {
  name: "save_place",
  args: { name: "Here", use_current_location: true },
};

describe("commandsNeedingYes", () => {
  it("asks before every delete, whoever wants it", () => {
    for (const source of ["form", "map", "text", "voice"] as const)
      expect(commandsNeedingYes([save, remove], source)).toEqual([remove]);
    const place: ValidCommand = {
      name: "delete_place",
      args: { place_id: "a" },
    };
    expect(commandsNeedingYes([place], "form")).toEqual([place]);
  });

  it("asks when the AI changes more than one mission", () => {
    const both = [update("a"), update("b")];
    expect(commandsNeedingYes(both, "text")).toEqual(both);
    expect(commandsNeedingYes(both, "suggestion")).toEqual(both);
    expect(commandsNeedingYes(both, "form")).toEqual([]);
  });

  it("asks when the AI sets the days of more than one mission", () => {
    const both = [setDays("a"), setDays("b")];
    expect(commandsNeedingYes(both, "text")).toEqual(both);
    expect(commandsNeedingYes(both, "voice")).toEqual(both);
    expect(commandsNeedingYes(both, "form")).toEqual([]);
  });

  it("counts a change for good and a change of days together", () => {
    const both = [update("a"), setDays("b")];
    expect(commandsNeedingYes([save, ...both], "voice")).toEqual(both);
  });

  it("does not ask for one mission, even when it is changed twice", () => {
    expect(commandsNeedingYes([update("a")], "voice")).toEqual([]);
    expect(commandsNeedingYes([update("a"), update("a")], "voice")).toEqual([]);
    expect(commandsNeedingYes([setDays("a")], "voice")).toEqual([]);
    expect(commandsNeedingYes([update("a"), setDays("a")], "voice")).toEqual(
      [],
    );
  });
});
