import { derivedOf } from "@/components/MissionCard/fixtures";
import {
  unlockedBy,
  unlockedByCompletion,
} from "@/components/MissionCard/unlocked";
import type { DerivedWorld, EngineMission, EnginePlace } from "@/engine/types";
import sample from "@contracts/sample-world.json";
import { describe, expect, it } from "vitest";

const waiting = derivedOf("locked", {
  reason: "waiting_for",
  waiting_for: ["ferry"],
});

describe("unlockedBy", () => {
  it("lists the missions that were waiting and are free now", () => {
    const before: DerivedWorld = {
      ferry: derivedOf("available"),
      stall: waiting,
    };
    const after: DerivedWorld = {
      ferry: derivedOf("done"),
      stall: derivedOf("upcoming", { starts_at: "2026-12-28T09:00" }),
    };
    expect(unlockedBy(before, after)).toEqual(["stall"]);
  });

  it("leaves out a mission that is still locked", () => {
    const before: DerivedWorld = { stall: waiting };
    const after: DerivedWorld = { stall: waiting };
    expect(unlockedBy(before, after)).toEqual([]);
  });

  it("leaves out a mission that was locked for its place, not for another mission", () => {
    const before: DerivedWorld = {
      gallery: derivedOf("locked", { reason: "place_closed" }),
    };
    const after: DerivedWorld = { gallery: derivedOf("available") };
    expect(unlockedBy(before, after)).toEqual([]);
  });

  it("leaves out a mission that was deleted in between", () => {
    const before: DerivedWorld = { stall: waiting };
    expect(unlockedBy(before, {})).toEqual([]);
  });

  it("leaves out a mission that was not locked before", () => {
    const before: DerivedWorld = { ferry: derivedOf("available") };
    const after: DerivedWorld = { ferry: derivedOf("done") };
    expect(unlockedBy(before, after)).toEqual([]);
  });
});

describe("unlockedByCompletion", () => {
  // The sample names what a mission waits for by its key. The API gives IDs.
  const idOf = new Map(sample.missions.map(({ key, id }) => [key, id]));
  const missions = sample.missions.map((mission) => ({
    ...mission,
    after: mission.after.map((key) => idOf.get(key) ?? key),
  })) as unknown as EngineMission[];
  const places = sample.places as unknown as EnginePlace[];
  // The sample world: the ferry, and the market stall that waits for it.
  const FERRY = "20000000-0000-4000-8000-000000000001";
  const NOW = "2026-12-28T06:22:00+05:30";
  const completed = {
    id: "30000000-0000-4000-8000-000000000001",
    verb: "completed" as const,
    mission: FERRY,
    occurrence_date: "2026-12-28",
    occurred_at: "2026-12-28T06:21:00+05:30",
    reverts: null,
  };

  it("finds the stall when the completion is in the events after, not before", () => {
    expect(
      unlockedByCompletion({
        missions,
        places,
        eventsBefore: [],
        eventsAfter: [completed],
        timezone: sample.timezone,
        now: NOW,
      }),
    ).toEqual(["20000000-0000-4000-8000-000000000002"]);
  });

  it("finds nothing when both worlds have the same events", () => {
    expect(
      unlockedByCompletion({
        missions,
        places,
        eventsBefore: [completed],
        eventsAfter: [completed],
        timezone: sample.timezone,
        now: NOW,
      }),
    ).toEqual([]);
  });
});
