import { changesToConfirm, commandsNeedingYes } from "@/commands/policy";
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

  it("asks before an area goes, and before the AI moves the home", () => {
    const gone: ValidCommand = { name: "remove_area", args: {} };
    const home: ValidCommand = { name: "set_home_area", args: {} };
    const unlock: ValidCommand = { name: "unlock_area", args: {} };
    for (const source of ["text", "voice", "suggestion"] as const)
      expect(commandsNeedingYes([gone, home, unlock], source)).toEqual([
        gone,
        home,
      ]);
    expect(commandsNeedingYes([gone, home, unlock], "form")).toEqual([gone]);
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

describe("changesToConfirm", () => {
  const id = (n: number) => `20000000-0000-4000-8000-00000000000${n}`;
  const move = (n: number): ValidCommand => ({
    name: "update_mission",
    args: { mission_id: id(n), window_start: "10:00" },
  });
  const skip: ValidCommand = { name: "skip", args: { mission_id: id(3) } };
  const look: ValidCommand = { name: "list_missions", args: {} };

  it("shows a skip that comes with a plan, and leaves out what only looks", () => {
    expect(changesToConfirm([move(1), look, move(2), skip], "voice")).toEqual([
      move(1),
      move(2),
      skip,
    ]);
  });

  it("asks nothing when no command needs a yes", () => {
    expect(changesToConfirm([move(1), skip], "voice")).toEqual([]);
    expect(changesToConfirm([move(1), move(2)], "form")).toEqual([]);
  });
});
