import { buildSnapshot } from "@/ai/snapshot";
import { idOf, mission, place, sampleWorldAt, world } from "@/ai/testWorld";
import { describe, expect, it } from "vitest";

describe("buildSnapshot on the sample world", () => {
  it("gives the sample ferry on Monday at 6:20 as the contract does", () => {
    const snapshot = buildSnapshot(
      sampleWorldAt("2026-12-28T06:20", {
        latitude: 9.96588,
        longitude: 76.27284,
      }),
    );
    expect(snapshot).toMatchObject({
      now: "2026-12-28T06:20",
      weekday: "Monday",
      timezone: "Asia/Kolkata",
    });
    const ferry = snapshot.missions.find(
      (row) => row.title === "Catch the ferry",
    );
    expect(ferry).toMatchObject({
      kind: "main",
      status: "upcoming",
      reason: null,
      waiting_for: [],
      starts_at: "2026-12-28T06:40",
      ends_at: "2026-12-28T07:10",
      repeats: "roster",
      place: "Harbour ferry jetty",
      distance: "about 2 km",
      estimate_minutes: 30,
    });
    // The contract's example shows one day. The engine also gives the later
    // days of the sample world, with their overrides' times.
    expect(ferry?.next_days).toEqual([
      { date: "2026-12-28", start: "06:40", end: "07:10" },
      { date: "2026-12-30", start: "14:00", end: "14:30" },
      { date: "2026-12-31", start: "08:15", end: null },
      { date: "2027-01-01", start: "21:30", end: "00:15" },
    ]);
  });

  it("orders missions today first, then by the next date", () => {
    const snapshot = buildSnapshot(sampleWorldAt("2026-12-28T06:20"));
    const titles = snapshot.missions.map((row) => row.title);
    expect(titles.indexOf("Catch the ferry")).toBeLessThan(
      titles.indexOf("Night market run"),
    );
  });
});

describe("buildSnapshot with a chapter", () => {
  const snapshot = buildSnapshot(
    sampleWorldAt("2026-12-28T06:20", null, { withChapter: true }),
  );

  it("shows it with what is left to do, and its list without IDs", () => {
    expect(snapshot.chapters).toEqual([
      {
        id: "a0000000-0000-4000-8000-000000000001",
        title: "Lantern festival",
        status: "running",
        in_focus: true,
        starts_on: "2026-12-28",
        ends_on: "2026-12-30",
        to_do: 3,
        checklist: [
          { text: "Paper lanterns", ticked: true },
          { text: "Camera with a full battery", ticked: false },
          { text: "Warm jacket", ticked: false },
        ],
      },
    ]);
  });

  it("says of a mission whose chapter it is, and lists those first", () => {
    const [first] = snapshot.missions;
    expect(first.chapter).toBe(snapshot.chapters[0].id);
    const sketch = snapshot.missions.find(
      ({ title }) => title === "Sketch the fishing nets",
    );
    expect(sketch).toMatchObject({ optional: true, checklist: [] });
    const ferry = snapshot.missions.find(
      ({ title }) => title === "Catch the ferry",
    );
    expect(ferry).toMatchObject({ chapter: null, optional: false });
  });

  it("leaves out one that is over", () => {
    const later = sampleWorldAt("2027-01-05T06:20", null, {
      withChapter: true,
    });
    expect(buildSnapshot(later).chapters).toEqual([]);
  });
});

describe("buildSnapshot on hand-made missions", () => {
  it("then by the next date, when neither is today", () => {
    const later = mission(1, {
      title: "Later",
      derived: { status: "upcoming", starts_at: "2026-12-30T09:00" },
    });
    const sooner = mission(2, {
      title: "Sooner",
      derived: { status: "upcoming", starts_at: "2026-12-29T09:00" },
    });
    const snapshot = buildSnapshot(world({ missions: [later, sooner] }));
    expect(snapshot.missions.map((row) => row.title)).toEqual([
      "Sooner",
      "Later",
    ]);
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
    const ids = buildSnapshot(world({ missions })).missions.map(
      (row) => row.id,
    );
    expect(ids).toHaveLength(60);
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

  it("never holds a note or a coordinate", () => {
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
    expect(text).not.toContain("latitude");
    expect(text).not.toContain("longitude");
    expect(text).toContain("zebraAlias");
  });
});
