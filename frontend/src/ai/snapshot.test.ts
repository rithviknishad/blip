import { buildSnapshot } from "@/ai/snapshot";
import { derived, idOf, mission, place, world } from "@/ai/testWorld";
import type { DeriveStatusInput } from "@/engine";
import { describe, expect, it, vi } from "vitest";

// Until packet 1A lands, deriveStatus throws. These tests answer for the dates
// they need: a mission occurs on every day except a cancelled override, or on
// the days listed in `occursOn`.
const occursOn = new Map<string, string[]>();
const engine = vi.hoisted(() => ({ deriveStatus: vi.fn() }));
vi.mock("@/engine", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  deriveStatus: engine.deriveStatus,
}));

engine.deriveStatus.mockImplementation(
  ({ mission, now }: DeriveStatusInput) => {
    const date = now.slice(0, 10);
    const days = occursOn.get(mission.id);
    const cancelled = mission.overrides.some(
      (day) => day.date === date && day.cancelled,
    );
    const occurs = !cancelled && (days ? days.includes(date) : true);
    return derived("upcoming", { occurrence_date: occurs ? date : null });
  },
);

describe("buildSnapshot", () => {
  it("gives the sample ferry as the contract does on Monday at 6:20", () => {
    occursOn.set(idOf(1), ["2026-12-28"]);
    const ferry = mission(1, {
      title: "Catch the ferry",
      kind: "main",
      place: idOf(1, 1),
      starts_on: "2026-12-26",
      recurrence: { type: "roster" },
      estimate_minutes: 30,
      notes: "private ferry note",
      place_read: place(),
      distance_m: 2000,
      derived: {
        status: "upcoming",
        occurrence_date: "2026-12-28",
        starts_at: "2026-12-28T06:40",
        ends_at: "2026-12-28T07:10",
      },
    });
    const snapshot = buildSnapshot(world({ missions: [ferry] }));
    expect(snapshot).toMatchObject({
      now: "2026-12-28T06:20",
      weekday: "Monday",
      timezone: "Asia/Kolkata",
    });
    expect(snapshot.missions[0]).toEqual({
      id: idOf(1),
      title: "Catch the ferry",
      kind: "main",
      status: "upcoming",
      reason: null,
      waiting_for: [],
      starts_at: "2026-12-28T06:40",
      ends_at: "2026-12-28T07:10",
      unlocks_at: null,
      repeats: "roster",
      next_days: [{ date: "2026-12-28", start: null, end: null }],
      place: "Harbour ferry jetty",
      distance: "about 2 km",
      estimate_minutes: 30,
    });
  });

  it("writes an end at midnight as 23:59 of the day before", () => {
    const late = mission(2, {
      derived: { status: "available", ends_at: "2026-12-29T00:00" },
    });
    const [row] = buildSnapshot(world({ missions: [late] })).missions;
    expect(row.ends_at).toBe("2026-12-28T23:59");
  });

  it("drops a cancelled day from next_days and takes times from an override", () => {
    const daily = mission(3, {
      recurrence: { type: "daily", every: 1 },
      window_start: "07:00",
      window_end: "08:00",
      overrides: [
        {
          date: "2026-12-29",
          window_start: null,
          window_end: null,
          cancelled: true,
        },
        {
          date: "2026-12-30",
          window_start: "09:00",
          window_end: "10:00",
          cancelled: false,
        },
      ],
    });
    const [row] = buildSnapshot(world({ missions: [daily] })).missions;
    expect(row.next_days.map((day) => day.date)).not.toContain("2026-12-29");
    expect(row.next_days).toHaveLength(6);
    expect(row.next_days.find((day) => day.date === "2026-12-30")).toEqual({
      date: "2026-12-30",
      start: "09:00",
      end: "10:00",
    });
    expect(row.next_days[0]).toEqual({
      date: "2026-12-28",
      start: "07:00",
      end: "08:00",
    });
  });

  it("gives a once mission no next_days", () => {
    const once = mission(4, { derived: { status: "upcoming" } });
    const [row] = buildSnapshot(world({ missions: [once] })).missions;
    expect(row.next_days).toEqual([]);
  });

  it("keeps at most 60 missions, today and overdue first, and finished ones only for today", () => {
    const missions = Array.from({ length: 70 }, (_, index) =>
      mission(100 + index, {
        derived: {
          status: "upcoming",
          starts_at: `2026-12-${String(29 + (index % 5)).padStart(2, "0")}T09:00`,
        },
      }),
    );
    missions.push(
      mission(200, {
        derived: { status: "done", occurrence_date: "2026-12-27" },
      }),
      mission(201, {
        derived: { status: "done", occurrence_date: "2026-12-28" },
      }),
      mission(202, {
        derived: { status: "overdue", occurrence_date: "2026-12-25" },
      }),
    );
    const snapshot = buildSnapshot(world({ missions }));
    const ids = snapshot.missions.map((row) => row.id);
    expect(snapshot.missions).toHaveLength(60);
    expect(ids[0]).toBe(idOf(202));
    expect(ids).toContain(idOf(201));
    expect(ids).not.toContain(idOf(200));
  });

  it("keeps at most 100 places, nearest first, then by name", () => {
    const places = Array.from({ length: 120 }, (_, index) =>
      place({
        id: idOf(index, 1),
        name: `Place ${String(index).padStart(3, "0")}`,
        latitude: 10.01 + index * 0.01,
        longitude: 76,
      }),
    );
    places.push(
      place({
        id: idOf(999, 1),
        name: "Right here",
        latitude: 10,
        longitude: 76,
      }),
    );
    const snapshot = buildSnapshot(
      world({ places, position: { latitude: 10, longitude: 76 } }),
    );
    expect(snapshot.places).toHaveLength(100);
    expect(snapshot.places[0].name).toBe("Right here");
    expect(snapshot.places[0].distance).toBe("about 100 m");
    expect(snapshot.places.slice(1, 3).map((item) => item.name)).toEqual([
      "Place 000",
      "Place 001",
    ]);
  });

  it("never holds a note, an address or a coordinate", () => {
    const secret = mission(5, {
      title: "Post the parcel",
      notes: "zebraMissionNote",
      place: idOf(1, 1),
      place_read: place({ notes: "zebraPlaceNote", aliases: ["zebraAlias"] }),
      distance_m: 1200,
    });
    const snapshot = buildSnapshot(
      world({
        missions: [secret],
        places: [place({ notes: "zebraPlaceNote", aliases: ["zebraAlias"] })],
        position: { latitude: 9.9, longitude: 76.2 },
      }),
    );
    const text = JSON.stringify(snapshot);
    expect(text).not.toContain("zebraMissionNote");
    expect(text).not.toContain("zebraPlaceNote");
    expect(text).not.toContain("9.98388");
    expect(text).not.toContain("76.27284");
    expect(text).not.toContain("9.9");
    expect(text).not.toContain("latitude");
    expect(text).not.toContain("longitude");
    expect(text).toContain("zebraAlias");
  });
});
