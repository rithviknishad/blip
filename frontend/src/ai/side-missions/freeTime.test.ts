import {
  freeTime,
  minutesBetween,
  timeSaid,
} from "@/ai/side-missions/freeTime";
import { mission, sampleWorldAt, world } from "@/ai/testWorld";
import type { DerivedStatus } from "@/engine/types";
import { describe, expect, it } from "vitest";

const at = (time: string, ...missions: ReturnType<typeof mission>[]) =>
  world({ local_now: `2026-12-28T${time}`, missions });
const on = (time: string) => `2026-12-28T${time}`;
const one = (
  derived: Partial<DerivedStatus>,
  patch: Partial<Parameters<typeof mission>[1]> = {},
) => mission(1, { ...patch, derived });

/** Until when there is time, or null when Blip keeps quiet. */
const ends = (...input: Parameters<typeof at>) =>
  freeTime(at(...input))?.until.slice(11) ?? null;

describe("when Blip may offer something by itself", () => {
  const starts = (time: string) =>
    one({ status: "upcoming", starts_at: on(time), unlocks_at: on(time) });

  it.each([
    ["nothing on the map: until the night", "15:00", [], "22:00"],
    ["exactly 45 minutes", "15:00", [starts("15:45")], "15:45"],
    ["one minute less", "15:01", [starts("15:45")], null],
    [
      "the first of several counts",
      "15:00",
      [starts("18:00"), starts("16:30")],
      "16:30",
    ],
    ["under way", "15:00", [one({ status: "active" })], null],
    ["overdue", "15:00", [one({ status: "overdue" })], null],
    [
      "done, skipped and missed ones don't count",
      "15:00",
      ["done", "skipped", "missed"].map((status) =>
        one({ status: status as "done", starts_at: on("15:10") }),
      ),
      "22:00",
    ],
  ])("%s", (_, time, missions, until) => {
    expect(ends(time, ...missions)).toBe(until);
  });

  it.each([
    ["in the night", "02:00", null],
    ["a minute before seven", "06:59", null],
    ["at seven", "07:00", "22:00"],
    ["late, with less than 45 minutes until ten", "21:16", null],
    ["the last moment", "21:15", "22:00"],
    ["at ten", "22:00", null],
  ])("%s", (_, time, until) => {
    expect(ends(time)).toBe(until);
  });

  it.each([
    ["on foot", 600, "15:50"],
    ["a longer way, by car", 8000, "15:25"],
    ["nobody knows how far", null, "16:00"],
  ])("the way to the next mission counts: %s", (_, distance_m, until) => {
    const next = one(
      { status: "upcoming", starts_at: on("16:00"), unlocks_at: on("16:00") },
      { distance_m },
    );
    expect(timeSaid(at("15:00", next), 600)?.until.slice(11)).toBe(until);
  });

  describe("a mission that is open now", () => {
    const open = (patch: Partial<DerivedStatus>, more = {}) =>
      one({ status: "available", starts_at: on("00:00"), ...patch }, more);

    it("can wait when it has no end", () => {
      expect(ends("15:00", open({}))).toBe("22:00");
    });
    it("needs me before its time runs out", () => {
      const parcel = { ends_at: on("17:00"), status: "available" } as const;
      expect(ends("15:00", open(parcel, { estimate_minutes: 15 }))).toBe(
        "16:45",
      );
      // Half an hour, when nobody said how long it takes.
      expect(ends("15:00", open(parcel))).toBe("16:30");
      expect(ends("16:00", open(parcel))).toBeNull();
      expect(ends("16:50", open(parcel))).toBeNull();
    });
    it("needs me now when it is a main one whose hour has begun", () => {
      const stall = { starts_at: on("09:00"), ends_at: on("19:00") };
      expect(ends("10:00", open(stall, { kind: "main" }))).toBeNull();
      expect(ends("10:00", open(stall, { kind: "chore" }))).toBe("18:30");
      // Main, but at any time of the day.
      expect(ends("10:00", open({}, { kind: "main" }))).toBe("22:00");
    });
  });

  describe("a mission that waits", () => {
    const waits = (patch: Partial<DerivedStatus>) =>
      one({ status: "locked", reason: "waiting_for", ...patch });

    it("counts from its start, because the other may be done by then", () => {
      expect(ends("15:00", waits({ starts_at: on("16:00") }))).toBe("16:00");
      expect(ends("15:30", waits({ starts_at: on("16:00") }))).toBeNull();
    });
    it("doesn't count when only the other one is left to do", () => {
      expect(ends("15:00", waits({ starts_at: on("09:00") }))).toBe("22:00");
    });
    it("for a place to open counts from the opening", () => {
      const closed = waits({
        reason: "place_closed",
        starts_at: on("00:00"),
        unlocks_at: on("16:00"),
      });
      expect(ends("15:00", closed)).toBe("16:00");
    });
  });
});

describe("with the sample world and the real engine", () => {
  const until = (local: string) =>
    freeTime(sampleWorldAt(local))?.until ?? null;

  it.each([
    // The ferry has another time every day.
    ["roster: twenty minutes before the ferry", "2026-12-28T06:20", null],
    ["roster: a day off", "2026-12-29T07:30", "2026-12-29T09:00"],
    ["roster: before the ferry of two o'clock", "2026-12-30T13:20", null],
    // From half past nine in the evening until after midnight.
    ["night: before the late ferry", "2027-01-01T20:50", null],
    ["night: the ferry ends after midnight", "2027-01-02T00:05", null],
    // The stall waits for the ferry, and nobody has said that it is done.
    [
      "waiting: the stall opens at nine",
      "2026-12-28T07:30",
      "2026-12-28T09:00",
    ],
    // The parcel has to go today, and the post office closes at five.
    ["the last day of the parcel", "2026-12-28T15:00", "2026-12-28T16:45"],
    ["the last hour of the parcel", "2026-12-28T16:10", null],
    [
      "it can wait while the post office opens again",
      "2026-12-26T15:00",
      "2026-12-26T18:40",
    ],
    ["a free evening", "2026-12-29T19:30", "2026-12-29T22:00"],
  ])("%s", (_, local, expected) => {
    expect(until(local)).toBe(expected);
  });
});

describe("the time that I say I have", () => {
  const ferry = (time: string) =>
    one({ status: "upcoming", starts_at: on(time), unlocks_at: on(time) });

  it("is what I said, also in the night and while something is open", () => {
    expect(timeSaid(at("23:30"), 60)).toEqual({
      minutes: 60,
      until: "2026-12-29T00:30",
    });
    const open = one({ status: "active" });
    expect(timeSaid(at("15:00", open), 90)?.minutes).toBe(90);
  });
  it("is an hour when I didn't say", () => {
    expect(timeSaid(at("15:00"), 0)?.minutes).toBe(60);
  });
  it("ends when a mission needs me", () => {
    expect(timeSaid(at("15:00", ferry("15:40")), 60)).toEqual({
      minutes: 40,
      until: on("15:40"),
    });
    expect(timeSaid(at("15:00", ferry("15:19")), 60)).toBeNull();
  });
});

it("counts minutes over midnight", () => {
  expect(minutesBetween("2026-12-31T23:30", "2027-01-01T00:15")).toBe(45);
});
