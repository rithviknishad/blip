import "@/i18n";

import { changeText, type Names } from "@/components/Common/changeText";
import { describe, expect, it } from "vitest";

const names: Names = {
  place: (id) => (id === "p" ? "Old town post office" : "this one"),
  mission: (id) => (id === "m" ? "Catch the ferry" : "this one"),
  chapter: (id) => (id === "c" ? "Lantern festival" : "this one"),
  now: "2026-12-28T06:20",
};
const change = (args: object) =>
  changeText({ mission_id: "x", ...args } as never, names);

describe("changeText", () => {
  it("names each field that changes, and no other", () => {
    expect(change({ window_start: "16:00", window_end: "17:00" })).toBe(
      "From: 4:00 PM, To: 5:00 PM",
    );
    expect(change({ starts_on: "2026-12-29", place_id: "p" })).toBe(
      "Where: Old town post office, When: tomorrow",
    );
    expect(change({ after: ["m"], estimate_minutes: 20 })).toBe(
      "Unlocks after: Catch the ferry, Takes about: 20 min",
    );
    expect(
      change({ kind: "chore", recurrence: { type: "daily", every: 1 } }),
    ).toBe("Kind: Chores, Repeats: Daily");
    expect(
      change({ chapter_id: "c", optional: true, checklist: ["Lens", "Socks"] }),
    ).toBe("Chapter: Lantern festival, Optional: Yes, Checklist: Lens, Socks");
  });

  it("says when a field becomes empty", () => {
    expect(
      change({ window_end: null, due_on: null, after: [], notes: "" }),
    ).toBe("To: –, Due: –, Unlocks after: –, Notes: –");
  });
});
