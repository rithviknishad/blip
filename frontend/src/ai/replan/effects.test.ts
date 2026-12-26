import { countChanged, effectsOf } from "@/ai/replan/effects";
import { sampleWorldAt } from "@/ai/testWorld";
import type { ValidCommand } from "@/commands";
import { deriveWorld } from "@/engine";
import type { MissionDay } from "@/types/mission/mission";
import type { World } from "@/world/types";
import { describe, expect, it } from "vitest";

const id = (n: number) => `20000000-0000-4000-8000-00000000000${n}`;
const FERRY = id(1); // Monday 6:40 to 7:10, on dates of its own
const STALL = id(2); // Monday to Saturday 9:00 to 13:00, after the ferry
const NIGHT_RUN = id(3); // Friday and Saturday 22:00 to 1:00
const PARCEL = id(4); // Once, from Saturday to Monday. Post office: 10:00 to 17:00
const PLANTS = id(6); // Every third day, until 19:00
const VIEWPOINT = id(8); // Once, at any time

/** Monday 28 December, 20 minutes before the ferry. */
const MORNING = "2026-12-28T06:20";

type UpdateArgs = Extract<ValidCommand, { name: "update_mission" }>["args"];
const update = (
  mission_id: string,
  fields: Omit<UpdateArgs, "mission_id">,
): ValidCommand => ({
  name: "update_mission",
  args: { mission_id, ...fields },
});

const setDays = (
  mission_id: string,
  ...days: (Partial<MissionDay> & { date: string })[]
): ValidCommand => ({
  name: "set_days",
  args: {
    mission_id,
    days: days.map((day) => ({
      window_start: null,
      window_end: null,
      cancelled: false,
      ...day,
    })),
  },
});

const ferryAt = (window_start: string, window_end: string | null) =>
  setDays(FERRY, { date: "2026-12-28", window_start, window_end });

/** The rows without the title and the kind, which are the mission's own. */
const rows = (commands: ValidCommand[], world: World) =>
  effectsOf(commands, world).map(({ mission_id, before, after, problem }) => [
    mission_id,
    before,
    after,
    problem,
  ]);

describe("effectsOf", () => {
  const world = sampleWorldAt(MORNING);

  it("shows a move by 30 minutes, in the order of the commands", () => {
    const plan = [
      ferryAt("07:10", "07:40"),
      setDays(STALL, {
        date: "2026-12-28",
        window_start: "09:30",
        window_end: "13:30",
      }),
    ];
    expect(effectsOf(plan, world)).toEqual([
      {
        mission_id: FERRY,
        title: "Catch the ferry",
        kind: "main",
        before: "6:40 AM–7:10 AM",
        after: "7:10 AM–7:40 AM",
        problem: null,
      },
      {
        mission_id: STALL,
        title: "Open the market stall",
        kind: "main",
        before: "9:00 AM–1:00 PM",
        after: "9:30 AM–1:30 PM",
        problem: null,
      },
    ]);
  });

  it("shows a move over midnight, which has not ended", () => {
    const late = sampleWorldAt("2026-12-28T06:20");
    expect(rows([ferryAt("23:45", "00:15")], late)).toContainEqual([
      FERRY,
      "6:40 AM–7:10 AM",
      "11:45 PM–12:15 AM",
      null,
    ]);
    // The other way: its night began yesterday, and it still counts for that day.
    const night = sampleWorldAt("2026-12-27T00:30");
    const plan = [update(NIGHT_RUN, { window_end: "02:00" })];
    expect(rows(plan, night)).toEqual([
      [
        NIGHT_RUN,
        "yesterday, 10:00 PM–1:00 AM",
        "yesterday, 10:00 PM–2:00 AM",
        null,
      ],
    ]);
  });

  it("shows a skip, of today and of a named date", () => {
    expect(
      rows(
        [
          { name: "skip", args: { mission_id: VIEWPOINT } },
          {
            name: "skip",
            args: { mission_id: FERRY, occurrence_date: "2026-12-30" },
          },
        ],
        world,
      ),
    ).toEqual([
      [VIEWPOINT, "Any time", "Skipped", null],
      [FERRY, "Wednesday, 2:00 PM–2:30 PM", "Skipped", null],
    ]);
  });

  it("warns when the place is closed during the whole new window", () => {
    const move = (window_start: string, window_end: string) =>
      rows([update(STALL, { window_start, window_end })], world);
    // The market closes at 6 PM.
    expect(move("18:30", "20:00")).toEqual([
      [STALL, "9:00 AM–1:00 PM", "6:30 PM–8:00 PM", "closed"],
    ]);
    // Open for a part of it, so it can still be done.
    expect(move("17:30", "20:00")[0]).toContain(null);
    expect(move("06:30", "08:30")[0]).toContain(null);
  });

  it("warns when the new window has already ended", () => {
    const evening = sampleWorldAt("2026-12-28T20:00");
    const plan = [update(PARCEL, { due_on: "2026-12-27" })];
    expect(rows(plan, evening)).toEqual([
      [PARCEL, "Any time today", "Until yesterday", "missed"],
    ]);
  });

  it("warns when a mission would wait for one that ends later", () => {
    const plan = [
      setDays(STALL, {
        date: "2026-12-28",
        window_start: "15:00",
        window_end: "16:30",
      }),
      ferryAt("16:00", "17:00"),
    ];
    expect(rows(plan, world)).toEqual([
      [STALL, "9:00 AM–1:00 PM", "3:00 PM–4:30 PM", "blocked"],
      [FERRY, "6:40 AM–7:10 AM", "4:00 PM–5:00 PM", null],
    ]);
    // Skipped, it is no longer in the way.
    const skip: ValidCommand = { name: "skip", args: { mission_id: FERRY } };
    expect(rows([...plan, skip], world)[0]).toContain(null);
  });

  it("names a mission that it does not move but gets in the way of", () => {
    const plan = [ferryAt("12:30", "13:30")];
    expect(rows(plan, world)).toEqual([
      [FERRY, "6:40 AM–7:10 AM", "12:30 PM–1:30 PM", null],
      [STALL, "9:00 AM–1:00 PM", "9:00 AM–1:00 PM", "blocked"],
    ]);
    expect(countChanged(effectsOf(plan, world))).toBe(1);
  });

  it("leaves out a mission that does not change", () => {
    const plan = [
      update(STALL, { window_start: "09:00" }),
      update(PARCEL, { title: "Send the parcel" }),
      ferryAt("06:40", "07:10"),
      update(id(9), { window_start: "09:00" }),
    ];
    expect(effectsOf(plan, world)).toEqual([]);
  });

  it("has a row for each date that changes, and says a day off", () => {
    const week = setDays(
      FERRY,
      { date: "2026-12-29", window_start: "07:15" },
      { date: "2026-12-30", cancelled: true },
      { date: "2026-12-31", window_start: "08:15" },
    );
    expect(rows([week], world)).toEqual([
      [FERRY, "Off", "tomorrow, 7:15 AM", null],
      [FERRY, "Wednesday, 2:00 PM–2:30 PM", "Off", null],
    ]);
    expect(countChanged(effectsOf([week], world))).toBe(1);
  });

  it.each([
    [{ starts_on: "2026-12-29", due_on: null }, "tomorrow"],
    [{ starts_on: "2026-12-29", due_on: "2026-12-29" }, "tomorrow"],
    [{ starts_on: "2026-12-29", due_on: "2027-01-01" }, "tomorrow–Friday"],
    [{ due_on: null }, "Any time"],
    [{ due_on: "2026-12-30" }, "Until Wednesday"],
    [{ window_end: "16:00" }, "Until 4:00 PM"],
    [{ starts_on: "2026-12-28", window_start: "16:00" }, "4:00 PM–12:00 AM"],
    [
      { starts_on: "2026-12-28", window_start: "16:00", due_on: "2026-12-30" },
      "4:00 PM–Wednesday",
    ],
  ])("says the window of %j as %s", (fields, after) => {
    expect(rows([update(PARCEL, fields)], world)[0]).toEqual([
      PARCEL,
      "Any time today",
      after,
      null,
    ]);
  });

  it("moves the next day of a mission that is not on today", () => {
    expect(rows([update(PLANTS, { window_end: "20:00" })], world)).toEqual([
      [PLANTS, "Until tomorrow, 7:00 PM", "Until tomorrow, 8:00 PM", null],
    ]);
  });

  it("knows what is done from the world, which has no events", () => {
    const done: World = {
      ...world,
      missions: world.missions.map((mission) =>
        mission.id === FERRY
          ? { ...mission, derived: { ...mission.derived, status: "done" } }
          : mission,
      ),
    };
    // Done, the ferry holds up nothing any more, whenever it was.
    const plan = [ferryAt("12:30", "13:30")];
    expect(rows(plan, done).map(([mission]) => mission)).toEqual([FERRY]);
  });

  it("agrees with the engine on what a move leads to", () => {
    const later = sampleWorldAt("2026-12-28T12:45");
    const [stall] = effectsOf([ferryAt("12:30", "13:30")], later).slice(1);
    expect(stall).toMatchObject({ mission_id: STALL, problem: "blocked" });
    const missions = later.missions.map((mission) =>
      mission.id === FERRY
        ? {
            ...mission,
            overrides: [
              {
                date: "2026-12-28",
                window_start: "12:30",
                window_end: "13:30",
                cancelled: false,
              },
            ],
          }
        : mission,
    );
    const derived = deriveWorld({ ...later, missions, events: [] });
    expect(derived[STALL]).toMatchObject({
      status: "locked",
      waiting_for: [FERRY],
    });
  });
});
