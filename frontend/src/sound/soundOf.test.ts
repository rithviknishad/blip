import type { BatchResult } from "@/commands/types";
import { soundOf } from "@/sound/soundOf";
import { expect, it } from "vitest";

const batch = (names: string[], ok = true) =>
  ({ ok, results: names.map((name) => ({ name, ok })) }) as BatchResult;

it.each([
  [["create_mission"], "added"],
  [["save_place", "create_mission"], "added"],
  [["create_mission", "create_mission", "create_mission"], "added"],
  [["start_navigation"], "started"],
  [["complete"], "complete"],
  [["create_mission", "complete"], "complete"],
  [["create_mission", "start_navigation"], "started"],
  // These are seen, and not heard.
  [["update_mission"], null],
  [["skip"], null],
  [["delete_mission"], null],
  [["arrive"], null],
  [["undo"], null],
  [["unlock_area"], null],
  [[], null],
])("%j sounds like %s, once", (names, sound) => {
  expect(soundOf(batch(names))).toBe(sound);
});

it("what failed or was refused has no sound of its own", () => {
  expect(soundOf(batch(["complete"], false))).toBeNull();
});
