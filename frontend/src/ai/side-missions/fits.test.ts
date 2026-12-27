import { fits, reachOf, usualHours } from "@/ai/side-missions/fits";
import type { OpeningRule } from "@/types/place/place";
import { expect, it } from "vitest";

const on = (time: string) => `2026-12-28T${time}`; // a Monday
const rule = (open: string, close: string, days = [1]) =>
  [{ days, open, close }] as OpeningRule[];

it.each([
  [45, 675],
  [60, 900],
  [120, 1800],
  [600, 3000],
])("with %i minutes, at most %i metres", (minutes, metres) => {
  expect(reachOf(minutes)).toBe(metres);
  const rules: OpeningRule[] = [];
  expect(fits({ metres, rules }, on("15:00"), minutes)).not.toBeNull();
  expect(fits({ metres: metres + 1, rules }, on("15:00"), minutes)).toBeNull();
});

it.each([
  ["no hours: always open", [], "15:00", null],
  ["open", rule("10:00", "18:00"), "15:00", "2026-12-28T18:00"],
  ["closed today", rule("10:00", "18:00", [2]), "15:00", "closed"],
  ["not open yet", rule("16:00", "18:00"), "15:00", "closed"],
  ["closed by now", rule("10:00", "15:00"), "15:00", "closed"],
  // Five minutes there, and twenty to stay.
  ["just long enough", rule("10:00", "15:25"), "15:00", "2026-12-28T15:25"],
  ["closes too soon", rule("10:00", "15:24"), "15:00", "closed"],
  ["until after midnight", rule("18:00", "02:00"), "23:30", "2026-12-29T02:00"],
  ["since yesterday", rule("18:00", "02:00", [7]), "00:30", "2026-12-28T02:00"],
  ["all day", rule("00:00", "00:00"), "15:00", "2026-12-29T00:00"],
] as const)("%s", (_, rules, time, closes) => {
  const found = fits({ metres: 300, rules }, on(time), 60);
  expect(found ? found.closes : "closed").toBe(closes);
});

it("the usual hours keep a museum out of the evening, and a park out of the night", () => {
  const isOffered = (category: "culture" | "outdoors", time: string) =>
    fits({ metres: 300, rules: usualHours(category) }, on(time), 60) !== null;
  expect(isOffered("culture", "15:00")).toBe(true);
  expect(isOffered("culture", "18:00")).toBe(false);
  expect(isOffered("outdoors", "18:00")).toBe(true);
  expect(isOffered("outdoors", "23:00")).toBe(false);
});
