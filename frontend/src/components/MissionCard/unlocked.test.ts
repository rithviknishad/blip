import { derivedOf } from "@/components/MissionCard/fixtures";
import { unlockedBy } from "@/components/MissionCard/unlocked";
import type { DerivedWorld } from "@/engine/types";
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
