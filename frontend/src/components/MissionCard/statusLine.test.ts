import {
  derivedOf,
  missionOf,
  worldOf,
} from "@/components/MissionCard/fixtures";
import { statusLine } from "@/components/MissionCard/statusLine";
import { describe, expect, it } from "vitest";

/** The line of one mission, in a world where it is the only one. */
const at = (...args: Parameters<typeof derivedOf>) => {
  const mission = missionOf("m", "Catch the ferry", derivedOf(...args));
  return statusLine(mission, worldOf([mission]));
};

describe("statusLine", () => {
  it("says when an active mission ends, or nothing when it has no end", () => {
    expect(at("active", { ends_at: "2026-12-28T07:10" })).toEqual({
      key: "status_active_until",
      values: { time: "7:10 AM" },
      tone: "plain",
    });
    expect(at("active")).toEqual({
      key: "status_active",
      values: {},
      tone: "plain",
    });
  });

  it("says any time, any time today, or until the end for an available mission", () => {
    expect(at("available")).toEqual({
      key: "status_any_time",
      values: {},
      tone: "plain",
    });
    // Midnight at the end of today is the start of tomorrow.
    expect(at("available", { ends_at: "2026-12-29T00:00" })).toEqual({
      key: "status_any_time_today",
      values: {},
      tone: "plain",
    });
    expect(at("available", { ends_at: "2026-12-28T18:00" })).toEqual({
      key: "status_available_until",
      values: { time: "6:00 PM" },
      tone: "plain",
    });
  });

  it("says when an upcoming mission starts", () => {
    expect(at("upcoming", { starts_at: "2026-12-28T06:40" })).toEqual({
      key: "status_upcoming",
      values: { time: "6:40 AM" },
      tone: "plain",
    });
  });

  it("says the last day of an overdue mission, with a midnight end on the day before", () => {
    expect(at("overdue", { ends_at: "2026-12-25T18:00" })).toEqual({
      key: "status_overdue",
      values: { day: "Friday" },
      tone: "bad",
    });
    expect(at("overdue", { ends_at: "2026-12-26T00:00" })).toEqual({
      key: "status_overdue",
      values: { day: "Friday" },
      tone: "bad",
    });
  });

  it("says when a missed mission ended", () => {
    expect(at("missed", { ends_at: "2026-12-28T05:00" })).toEqual({
      key: "status_missed",
      values: { time: "5:00 AM" },
      tone: "bad",
    });
  });

  it("says done and skipped", () => {
    expect(at("done")).toEqual({
      key: "status_done",
      values: {},
      tone: "plain",
    });
    expect(at("skipped")).toEqual({
      key: "status_skipped",
      values: {},
      tone: "plain",
    });
  });

  it("says the next unlock of a dormant mission, or that nothing is scheduled", () => {
    expect(at("dormant", { unlocks_at: "2026-12-29T10:00" })).toEqual({
      key: "status_next",
      values: { time: "tomorrow, 10:00 AM" },
      tone: "plain",
    });
    // No start time: any hour of that day, not "12:00 AM".
    expect(at("dormant", { unlocks_at: "2026-12-29T00:00" })).toEqual({
      key: "status_next",
      values: { time: "tomorrow" },
      tone: "plain",
    });
    const midnight = {
      ...missionOf(
        "m",
        "Watch the sky",
        derivedOf("dormant", { unlocks_at: "2026-12-29T00:00" }),
      ),
      window_start: "00:00",
    };
    expect(statusLine(midnight, worldOf([midnight]))).toEqual({
      key: "status_next",
      values: { time: "tomorrow, 12:00 AM" },
      tone: "plain",
    });
    expect(at("dormant")).toEqual({
      key: "status_nothing",
      values: {},
      tone: "plain",
    });
  });

  it("names the one mission that a locked mission waits for", () => {
    const ferry = missionOf("ferry", "Catch the ferry", derivedOf("upcoming"));
    const stall = missionOf(
      "stall",
      "Open the market stall",
      derivedOf("locked", { reason: "waiting_for", waiting_for: ["ferry"] }),
    );
    expect(statusLine(stall, worldOf([ferry, stall]))).toEqual({
      key: "locked_waiting",
      values: { title: "Catch the ferry" },
      tone: "warn",
    });
  });

  it("names the first of several missions and counts the rest", () => {
    const a = missionOf("a", "Post the parcel", derivedOf("done"));
    const b = missionOf("b", "Water the garden plot", derivedOf("done"));
    const c = missionOf("c", "Find the viewpoint", derivedOf("done"));
    const locked = missionOf(
      "x",
      "Open the gallery",
      derivedOf("locked", {
        reason: "waiting_for",
        waiting_for: ["a", "b", "c"],
      }),
    );
    expect(statusLine(locked, worldOf([a, b, c, locked]))).toEqual({
      key: "locked_waiting_many",
      values: { title: "Post the parcel", count: 2 },
      tone: "warn",
    });
  });

  it("says when a locked mission's place opens, when its place is closed", () => {
    const closed = missionOf(
      "x",
      "See the new gallery",
      derivedOf("locked", {
        reason: "place_closed",
        unlocks_at: "2026-12-29T10:00",
      }),
    );
    expect(statusLine(closed, worldOf([closed]))).toEqual({
      key: "locked_closed",
      values: { place: "Harbour gallery", time: "tomorrow, 10:00 AM" },
      tone: "warn",
    });
  });
});
