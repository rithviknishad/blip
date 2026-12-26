import { isReplan } from "@/ai/replan/replan";
import type { ValidCommand } from "@/commands";
import { describe, expect, it } from "vitest";

const update = (mission_id: string, fields: object): ValidCommand => ({
  name: "update_mission",
  args: { mission_id, ...fields },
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
const create: ValidCommand = {
  name: "create_mission",
  args: { title: "Post the parcel", kind: "chore", window_start: "16:00" },
};

describe("isReplan", () => {
  it("is true for two commands that move a time", () => {
    const later = update("a", { window_start: "10:00" });
    expect(isReplan([later, update("b", { due_on: null })])).toBe(true);
    expect(isReplan([later, setDays("b")])).toBe(true);
    expect(isReplan([create, setDays("a"), setDays("b")])).toBe(true);
  });

  it("is false for one move, and for changes that move nothing", () => {
    const later = update("a", { window_start: "10:00" });
    expect(isReplan([])).toBe(false);
    expect(isReplan([later])).toBe(false);
    expect(isReplan([later, create])).toBe(false);
    expect(isReplan([later, update("b", { title: "New" })])).toBe(false);
    expect(isReplan([later, { name: "skip", args: { mission_id: "b" } }])).toBe(
      false,
    );
  });
});
