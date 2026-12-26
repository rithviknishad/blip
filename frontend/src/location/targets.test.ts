import {
  derived,
  idOf,
  mission,
  place,
  sampleWorldAt,
  world,
} from "@/ai/testWorld";
import { MISSION_STATUSES } from "@/engine/types";
import { targetsOf } from "@/location/targets";
import { describe, expect, it } from "vitest";

const turn = { occurrence_date: "2026-12-28" };
const titles = (localNow: string) => {
  const sample = sampleWorldAt(localNow);
  return targetsOf(sample, []).map(
    ({ id }) => sample.missions.find((item) => item.id === id)!.title,
  );
};

describe("targetsOf", () => {
  it("takes places of missions that I could be done with", () => {
    const missions = MISSION_STATUSES.map((status, i) =>
      mission(i + 1, { place_read: place(), derived: { status, ...turn } }),
    );
    const found = targetsOf(world({ missions }), []);
    expect(
      found.map(
        ({ id }) => missions.find((item) => item.id === id)!.derived.status,
      ),
    ).toEqual(["available", "active", "overdue"]);
  });

  it("takes one that starts within 30 minutes", () => {
    // The ferry leaves at 6:40.
    expect(titles("2026-12-28T06:09")).not.toContain("Catch the ferry");
    expect(titles("2026-12-28T06:10")).toContain("Catch the ferry");
  });

  it("leaves out missions without a place", () => {
    const missions = [mission(1, { derived: { status: "active", ...turn } })];
    expect(targetsOf(world({ missions }), [])).toEqual([]);
  });

  it("knows the arrivals that are recorded, each for its own turn", () => {
    const missions = [
      mission(1, {
        place_read: place({ arrival_radius_m: 150 }),
        derived: derived("available", turn),
      }),
    ];
    const recorded = (
      verb: "arrived" | "started",
      occurrence_date: string,
      n = 1,
    ) =>
      targetsOf(world({ missions }), [
        { verb, mission: idOf(n), occurrence_date },
      ])[0]?.recorded;
    expect(recorded("arrived", "2026-12-28")).toBe(true);
    expect(recorded("arrived", "2026-12-27")).toBe(false);
    expect(recorded("arrived", "2026-12-28", 2)).toBe(false);
    expect(recorded("started", "2026-12-28")).toBe(false);
  });
});
