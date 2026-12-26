import {
  derivedOf,
  missionOf,
  NOW,
  worldOf,
} from "@/components/MissionCard/fixtures";
import type { World } from "@/world/types";
import { describe, expect, it } from "vitest";

import { daySlots, nowLeft } from "@/components/Desktop/timeline";

const TODAY = NOW.slice(0, 10);
const at = (time: string, date = TODAY) => `${date}T${time}`;
const onTrack = (minutes: number) => ((minutes - 300) / 1260) * 100;
const withNow = (local: string): World => ({
  ...worldOf([]),
  local_now: local,
});

describe("daySlots", () => {
  it("puts a slot where its start is on the track from 05:00 to 02:00", () => {
    const world = worldOf([
      missionOf(
        "1",
        "Ferry",
        derivedOf("upcoming", { starts_at: at("06:40"), ends_at: at("07:10") }),
      ),
    ]);
    expect(daySlots(world, [])).toEqual([
      {
        id: "1",
        title: "Ferry",
        kind: "main",
        left: onTrack(400),
        width: (30 / 1260) * 100,
        dim: false,
      },
    ]);
  });

  it("clamps a slot that starts before 05:00 to the left edge", () => {
    const world = worldOf([
      missionOf(
        "1",
        "Early",
        derivedOf("upcoming", { starts_at: at("04:00"), ends_at: at("04:30") }),
      ),
    ]);
    const [slot] = daySlots(world, []);
    expect(slot?.left).toBe(0);
    expect(slot?.width).toBeCloseTo(2.2);
  });

  it("runs a slot over midnight to the next day, inside the track", () => {
    const world = worldOf([
      missionOf(
        "1",
        "Night run",
        derivedOf("upcoming", {
          starts_at: at("23:30"),
          ends_at: at("00:45", "2026-12-29"),
        }),
      ),
    ]);
    const [slot] = daySlots(world, []);
    expect(slot?.left).toBeCloseTo(onTrack(1410));
    expect(slot?.width).toBeCloseTo((75 / 1260) * 100);
    expect(slot!.left + slot!.width).toBeLessThanOrEqual(100);
  });

  it("gives a slot without an end 45 minutes, and at least 2.2% of the track", () => {
    const world = worldOf([
      missionOf("1", "Open", derivedOf("upcoming", { starts_at: at("10:00") })),
      missionOf(
        "2",
        "Short",
        derivedOf("upcoming", {
          starts_at: at("12:00"),
          ends_at: at("12:05"),
        }),
      ),
    ]);
    const [open, short] = daySlots(world, []);
    expect(open?.width).toBeCloseTo((45 / 1260) * 100);
    expect(short?.width).toBeCloseTo(2.2);
  });

  it("keeps a slot inside the track at its right end", () => {
    const world = worldOf([
      missionOf(
        "1",
        "Late",
        derivedOf("upcoming", {
          starts_at: at("23:59"),
          ends_at: at("02:30", "2026-12-29"),
        }),
      ),
    ]);
    const [slot] = daySlots(world, []);
    expect(slot!.left + slot!.width).toBeCloseTo(100);
  });

  it("puts the later of two slots at the same time last, so it is on top", () => {
    const world = worldOf([
      missionOf(
        "1",
        "Later",
        derivedOf("upcoming", { starts_at: at("10:00"), ends_at: at("11:00") }),
      ),
      missionOf(
        "2",
        "Earlier",
        derivedOf("upcoming", { starts_at: at("09:30"), ends_at: at("10:30") }),
      ),
      missionOf(
        "3",
        "Same",
        derivedOf("upcoming", { starts_at: at("10:00"), ends_at: at("10:20") }),
      ),
    ]);
    expect(daySlots(world, []).map(({ id }) => id)).toEqual(["2", "1", "3"]);
  });

  it("leaves out a hidden kind", () => {
    const world = worldOf([
      missionOf(
        "1",
        "Chore",
        derivedOf("upcoming", { starts_at: at("10:00") }),
        { kind: "chore" },
      ),
      missionOf("2", "Main", derivedOf("upcoming", { starts_at: at("11:00") })),
    ]);
    expect(daySlots(world, ["chore"]).map(({ id }) => id)).toEqual(["2"]);
  });

  it("leaves out a mission that is not on this day, or has no start", () => {
    const world = worldOf([
      missionOf(
        "1",
        "Tomorrow",
        derivedOf("upcoming", {
          occurrence_date: "2026-12-29",
          starts_at: at("09:00", "2026-12-29"),
        }),
      ),
      missionOf("2", "Any time", derivedOf("available", { starts_at: null })),
      missionOf(
        "3",
        "Today",
        derivedOf("upcoming", { starts_at: at("09:00") }),
      ),
    ]);
    expect(daySlots(world, []).map(({ id }) => id)).toEqual(["3"]);
  });

  it("still shows the day before until 02:00, when the track ends", () => {
    const night = missionOf(
      "1",
      "Night run",
      derivedOf("available", {
        occurrence_date: TODAY,
        starts_at: at("22:00"),
        ends_at: at("01:00", "2026-12-29"),
      }),
    );
    const morning = missionOf(
      "2",
      "Ferry",
      derivedOf("upcoming", {
        occurrence_date: "2026-12-29",
        starts_at: at("06:40", "2026-12-29"),
      }),
    );
    const titles = (local_now: string) =>
      daySlots({ ...worldOf([night, morning]), local_now }, []).map(
        ({ title }) => title,
      );
    expect(titles("2026-12-29T00:30")).toEqual(["Night run"]);
    expect(titles("2026-12-29T01:59")).toEqual(["Night run"]);
    expect(titles("2026-12-29T02:00")).toEqual(["Ferry"]);
  });

  it("dims a mission that is done, skipped or missed", () => {
    const world = worldOf([
      missionOf("1", "Done", derivedOf("done", { starts_at: at("08:00") })),
      missionOf(
        "2",
        "Skipped",
        derivedOf("skipped", { starts_at: at("09:00") }),
      ),
      missionOf("3", "Missed", derivedOf("missed", { starts_at: at("10:00") })),
      missionOf("4", "Active", derivedOf("active", { starts_at: at("11:00") })),
    ]);
    expect(daySlots(world, []).map(({ dim }) => dim)).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });
});

describe("nowLeft", () => {
  it("is null before 05:00 and at 02:00, and on the track otherwise", () => {
    expect(nowLeft(withNow(at("04:59")))).toBeNull();
    expect(nowLeft(withNow(at("05:00")))).toBe(0);
    expect(nowLeft(withNow(at("06:20")))).toBeCloseTo(onTrack(380));
    expect(nowLeft(withNow(at("01:59")))).toBeCloseTo(onTrack(1559));
    expect(nowLeft(withNow(at("02:00")))).toBeNull();
  });
});
