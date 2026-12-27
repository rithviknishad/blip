import type { MissionStatus } from "@/engine/types";
import { changes, drawn, shifts } from "@/map/markers/layout";
import type { PlaceRead } from "@/types/place/place";
import type { WorldMission } from "@/world/types";
import sampleWorld from "@contracts/sample-world.json";
import { describe, expect, it } from "vitest";

const place = (key: string): PlaceRead | null => {
  const found = sampleWorld.places.find((item) => item.key === key);
  return found ? ({ ...found, id: found.id } as unknown as PlaceRead) : null;
};

/** A mission from the sample world, with the status and place given. */
function mission(
  key: string,
  status: MissionStatus,
  placeKey: string | null,
): WorldMission {
  const base = sampleWorld.missions.find((item) => item.key === key);
  if (!base) throw new Error(`no sample mission ${key}`);
  return {
    ...base,
    id: base.id,
    place: placeKey ? (place(placeKey)?.id ?? null) : null,
    derived: {
      status,
      reason: null,
      occurrence_date: null,
      starts_at: null,
      ends_at: null,
      unlocks_at: null,
      waiting_for: [],
    },
    place_read: placeKey ? place(placeKey) : null,
    distance_m: null,
  } as unknown as WorldMission;
}

const STATUSES: MissionStatus[] = [
  "dormant",
  "upcoming",
  "locked",
  "available",
  "active",
  "overdue",
  "done",
  "skipped",
  "missed",
];

describe("drawn", () => {
  it("puts one that steps back under all others, unless it is selected", () => {
    const ferry = mission("ferry", "available", "jetty");
    const missions = [ferry, mission("parcel", "done", "post")];
    const order = (selected: string | null, back: string[]) =>
      drawn(missions, selected, new Set(back)).map(({ id }) => id);
    const [front, behind] = missions.map(({ id }) => id);
    expect(order(null, [])).toEqual([behind, front]);
    expect(order(null, [front])).toEqual([front, behind]);
    expect(order(front, [front])).toEqual([behind, front]);
  });

  it("leaves out a mission without a place", () => {
    const missions = [mission("filter", "available", null)];
    expect(drawn(missions, null)).toEqual([]);
  });

  it("leaves out a dormant mission that repeats", () => {
    const missions = [
      {
        ...mission("ferry", "dormant", "jetty"),
        recurrence: { type: "daily", every: 1 },
      } as WorldMission,
    ];
    expect(drawn(missions, null)).toEqual([]);
  });

  it("draws a dormant mission that happens once, since it is still to come", () => {
    const missions = [
      {
        ...mission("ferry", "dormant", "jetty"),
        recurrence: { type: "once" },
      } as WorldMission,
    ];
    expect(drawn(missions, null).map(({ id }) => id)).toEqual([missions[0].id]);
  });

  it("keeps a selected repeating dormant mission", () => {
    const missions = [
      {
        ...mission("ferry", "dormant", "jetty"),
        recurrence: { type: "daily", every: 1 },
      } as WorldMission,
    ];
    expect(drawn(missions, missions[0].id).map(({ id }) => id)).toEqual([
      missions[0].id,
    ]);
  });

  it("orders all nine statuses, the selected one last", () => {
    // Given in reverse, with the dormant one selected so that all nine show.
    const missions = [...STATUSES].reverse().map((status) => ({
      ...mission("ferry", status, "jetty"),
      id: status,
    }));
    const order = drawn(missions, "dormant").map(({ id }) => id);
    expect(order).toEqual([
      "skipped",
      "missed",
      "done",
      "locked",
      "upcoming",
      "available",
      "overdue",
      "active",
      "dormant",
    ]);
  });
});

describe("shifts", () => {
  it("gives one mission at a place no shift", () => {
    const missions = [mission("ferry", "available", "jetty")];
    expect(shifts(missions).get(missions[0].id)).toBe(0);
  });

  it("spreads three missions at one place by 34 pixels", () => {
    const missions = [
      mission("ferry", "available", "jetty"),
      mission("stall", "available", "jetty"),
      mission("night-run", "available", "jetty"),
    ];
    const sorted = missions.map(({ id }) => id).sort();
    expect(shifts(missions).get(sorted[0])).toBe(-34);
    expect(shifts(missions).get(sorted[1])).toBe(0);
    expect(shifts(missions).get(sorted[2])).toBe(34);
  });
});

describe("changes", () => {
  const before = [mission("ferry", "locked", "jetty")];
  const [ferry] = before;

  it("is empty for a first draw", () => {
    expect(changes(null, before)).toEqual({ landed: [], unlocked: [] });
  });

  it("lists a mission that is new", () => {
    const after = [...before, mission("stall", "available", "market")];
    expect(changes(before, after).landed).toEqual([after[1].id]);
  });

  it("lists a locked mission that is now available", () => {
    const after = [mission("ferry", "available", "jetty")];
    expect(changes(before, after)).toEqual({
      landed: [],
      unlocked: [ferry.id],
    });
  });

  it("lists nothing for a mission that was removed", () => {
    expect(changes(before, [])).toEqual({ landed: [], unlocked: [] });
  });
});
