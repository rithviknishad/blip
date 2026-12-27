import type { ChapterMission } from "@/engine/types";
import {
  askingMissions,
  completionsOf,
  pointsIn,
  progressOf,
  type Completion,
  type Progress,
} from "@/progress/progress";
import type { EventRead } from "@/types/event/event";
import type { MissionKind, Recurrence } from "@/types/mission/mission";
import { describe, expect, it } from "vitest";

const ZONE = "Asia/Kolkata";
/** Monday. */
const today = { date: "2026-12-28", timezone: ZONE };

function mission(
  id: string,
  fields: Partial<ChapterMission> = {},
): ChapterMission {
  return {
    id,
    title: id,
    kind: "chore",
    place: null,
    starts_on: "2026-01-01",
    ends_on: null,
    due_on: null,
    window_start: null,
    window_end: null,
    recurrence: { type: "once" },
    overrides: [],
    after: [],
    chapter: null,
    optional: false,
    ...fields,
  };
}
const daily: Recurrence = { type: "daily", every: 1 };
const off = (date: string) => ({
  date,
  window_start: null,
  window_end: null,
  cancelled: true,
});
const on = (date: string) => ({ ...off(date), cancelled: false });

let count = 0;
/** Finished on a day, at noon where the user is. */
function done(
  day: string,
  fields: Partial<Completion> & { kind?: MissionKind } = {},
): Completion {
  count++;
  return {
    id: `event-${count}`,
    command_id: `command-${count}`,
    mission: `mission-${count}`,
    kind: "chore",
    occurrence_date: day,
    occurred_at: `${day}T12:00:00+05:30`,
    ...fields,
  };
}

const NOTHING: Progress = {
  points: 0,
  level: 1,
  into_level: 0,
  streak: 0,
  best_streak: 0,
  done_today: 0,
  done_week: 0,
  by_kind: { main: 0, exploration: 0, chore: 0 },
};

const chores = mission("chores", { recurrence: daily });
const table: {
  name: string;
  completions: Completion[];
  missions?: ChapterMission[];
  timezone?: string;
  expected: Partial<Progress>;
}[] = [
  { name: "none", completions: [], missions: [chores], expected: NOTHING },
  {
    name: "one of each kind, today",
    completions: [
      done("2026-12-28", { kind: "main" }),
      done("2026-12-28", { kind: "exploration" }),
      done("2026-12-28", { kind: "chore" }),
    ],
    expected: {
      points: 60,
      level: 1,
      into_level: 60,
      streak: 1,
      best_streak: 1,
      done_today: 3,
      done_week: 3,
      by_kind: { main: 1, exploration: 1, chore: 1 },
    },
  },
  {
    name: "one that nobody had to do is worth more",
    completions: [
      done("2026-12-28", { kind: "exploration", optional: true }),
      done("2026-12-28", { kind: "chore", optional: false }),
    ],
    expected: { points: 40 },
  },
  {
    name: "three days in a row, and today is not over yet",
    completions: ["2026-12-25", "2026-12-26", "2026-12-27"].map((day) =>
      done(day),
    ),
    missions: [chores],
    expected: { streak: 3, best_streak: 3, done_today: 0, done_week: 0 },
  },
  {
    name: "a day on which something was left undone breaks it",
    completions: ["2026-12-24", "2026-12-25", "2026-12-27"].map((day) =>
      done(day),
    ),
    missions: [chores],
    expected: { streak: 1, best_streak: 2 },
  },
  {
    name: "a roster day off neither breaks nor adds",
    completions: [
      done("2026-12-25", { mission: "ferry" }),
      done("2026-12-27", { mission: "ferry" }),
    ],
    missions: [
      mission("ferry", {
        recurrence: { type: "roster" },
        overrides: [on("2026-12-25"), off("2026-12-26"), on("2026-12-27")],
      }),
    ],
    expected: { streak: 2, best_streak: 2 },
  },
  {
    name: "nor does a day without any mission",
    completions: [done("2026-12-21"), done("2026-12-28")],
    missions: [
      mission("weekly", {
        starts_on: "2026-12-21",
        recurrence: { type: "weekly", every: 1, days: [1] },
      }),
    ],
    expected: { streak: 2, best_streak: 2 },
  },
  {
    name: "an open errand asks every day until it is done",
    completions: [
      done("2026-12-22"),
      done("2026-12-26", { mission: "parcel", occurrence_date: "2026-12-23" }),
    ],
    missions: [mission("parcel", { starts_on: "2026-12-23" })],
    expected: { streak: 1, best_streak: 1 },
  },
  {
    name: "and asks nothing after that",
    completions: [
      done("2026-12-23", { mission: "parcel" }),
      done("2026-12-27"),
    ],
    missions: [mission("parcel", { starts_on: "2026-12-23" })],
    expected: { streak: 2, best_streak: 2 },
  },
  {
    name: "midnight is the user's: 23:59 and 00:01 are two days",
    completions: [
      done("2026-12-27", { occurred_at: "2026-12-27T18:29:00Z" }),
      done("2026-12-28", { occurred_at: "2026-12-27T18:31:00Z" }),
    ],
    expected: { streak: 2, done_today: 1, done_week: 1 },
  },
  {
    name: "and in another timezone the same two are one day",
    completions: [
      done("2026-12-27", { occurred_at: "2026-12-27T18:29:00Z" }),
      done("2026-12-28", { occurred_at: "2026-12-27T18:31:00Z" }),
    ],
    timezone: "UTC",
    expected: { streak: 1, done_today: 0, done_week: 0 },
  },
  {
    name: "a night run that is finished after midnight does not break its own day",
    completions: [
      done("2026-12-25", { mission: "night" }),
      done("2026-12-26", {
        mission: "night",
        occurred_at: "2026-12-27T00:30:00+05:30",
      }),
    ],
    missions: [
      mission("night", {
        recurrence: { type: "weekly", every: 1, days: [5, 6] },
        window_start: "22:00",
        window_end: "01:00",
      }),
    ],
    expected: { streak: 2, best_streak: 2 },
  },
  {
    name: "a deleted mission keeps its points",
    completions: [done("2026-12-28", { kind: "main", mission: "gone" })],
    missions: [],
    expected: {
      points: 30,
      streak: 1,
      by_kind: { main: 1, exploration: 0, chore: 0 },
    },
  },
  {
    name: "the same turn told twice counts once",
    completions: [
      done("2026-12-28", { mission: "ferry" }),
      done("2026-12-28", { mission: "ferry" }),
    ],
    expected: { points: 10, done_today: 1 },
  },
  {
    name: "the week begins on Monday",
    completions: [done("2026-12-27", { kind: "main" }), done("2026-12-28")],
    expected: { done_week: 1, by_kind: { main: 0, exploration: 0, chore: 1 } },
  },
];

describe("progressOf", () => {
  it.each(table)(
    "$name",
    ({ completions, missions = [], timezone = ZONE, expected }) => {
      expect(
        progressOf(completions, missions, { ...today, timezone }),
      ).toMatchObject(expected);
    },
  );

  it.each([
    [0, 1, 0],
    [90, 1, 90],
    [100, 2, 0],
    [290, 2, 190],
    [300, 3, 0],
    [600, 4, 0],
  ])("%i points are level %i and %i more", (points, level, into_level) => {
    const completions = Array.from({ length: points / 10 }, () =>
      done("2026-12-28"),
    );
    expect(progressOf(completions, [], today)).toMatchObject({
      points,
      level,
      into_level,
    });
    expect(into_level).toBeLessThan(pointsIn(level));
  });

  it("does a year of data in under 20 ms", () => {
    const missions = [
      ...Array.from({ length: 30 }, (_, n) =>
        mission(`daily-${n}`, {
          recurrence: { type: "daily", every: 1 + (n % 7) },
        }),
      ),
      ...Array.from({ length: 30 }, (_, n) =>
        mission(`once-${n}`, { starts_on: "2026-12-20" }),
      ),
    ];
    const start = Date.parse("2026-01-01T06:30:00Z");
    const completions = Array.from({ length: 4 * 362 }, (_, n) => {
      const at = new Date(start + Math.floor(n / 4) * 86_400_000);
      const day = at.toISOString().slice(0, 10);
      return done(day, {
        mission: `daily-${n % 4}`,
        occurred_at: at.toISOString(),
      });
    }).filter(({ occurrence_date }) => occurrence_date?.slice(-1) !== "5");
    progressOf(completions, missions, today); // the first call loads the calendar
    const times = Array.from({ length: 5 }, () => {
      const from = performance.now();
      const { streak, points } = progressOf(completions, missions, today);
      expect(points).toBeGreaterThan(10_000);
      expect(streak).toBeGreaterThan(0);
      return performance.now() - from;
    });
    // A shared machine at GitHub took 23. There, the limit only ends a test that hangs.
    expect(Math.min(...times)).toBeLessThan(process.env.CI ? 60 : 20);
  });
});

const event = (id: string, fields: Partial<EventRead> = {}): EventRead => ({
  id,
  verb: "completed",
  mission: "ferry",
  place: null,
  chapter: null,
  occurrence_date: "2026-12-28",
  occurred_at: "2026-12-28T06:50:00+05:30",
  source: "map",
  command_id: `command of ${id}`,
  batch_id: null,
  reverts: null,
  created_date: "2026-12-28T06:50:00+05:30",
  ...fields,
});

describe("completionsOf", () => {
  const ferry = mission("ferry", { kind: "main" });
  const old = done("2026-12-20", { id: "old", kind: "exploration" });
  const kinds = (events: EventRead[], history = [old]) =>
    completionsOf(history, events, [ferry]).map(({ kind }) => kind);

  it("adds what this device has done since", () => {
    expect(kinds([event("new")])).toEqual(["exploration", "main"]);
  });
  it("knows what was optional in its chapter, and only there", () => {
    const extra = (fields: Partial<ChapterMission>) =>
      completionsOf(
        [],
        [event("new")],
        [mission("ferry", { optional: true, ...fields })],
      ).map(({ optional }) => optional);
    expect(extra({ chapter: "trip" })).toEqual([true]);
    expect(extra({ chapter: null })).toEqual([false]);
  });
  it("counts one that the history has by now once", () => {
    const { command_id } = event("new");
    const known = done("2026-12-28", { id: "from the server", command_id });
    expect(kinds([event("new")], [old, known])).toHaveLength(2);
  });
  it("leaves out what was undone, old or new", () => {
    const undone = (id: string) =>
      event(`undo ${id}`, { verb: "undone", reverts: id });
    expect(kinds([undone("new"), event("new")])).toEqual(["exploration"]);
    expect(kinds([undone("old")])).toEqual([]);
  });
  it("so an undone mission loses its points", () => {
    const pointsAfter = (events: EventRead[]) =>
      progressOf(completionsOf([old], events, [ferry]), [ferry], today).points;
    expect(pointsAfter([event("new")])).toBe(50);
    expect(
      pointsAfter([
        event("undo", { verb: "undone", reverts: "new" }),
        event("new"),
      ]),
    ).toBe(20);
  });
  it("leaves out what is not a completion", () => {
    expect(
      kinds([event("a", { verb: "started" }), event("b", { verb: "skipped" })]),
    ).toHaveLength(1);
  });
});

it("a skipped errand asks for nothing, until that is undone", () => {
  const missions = [mission("ferry"), mission("chores", { recurrence: daily })];
  const skips = [
    event("a", { verb: "skipped" }),
    event("b", { verb: "skipped", mission: "chores" }),
  ];
  const left = (events: EventRead[]) =>
    askingMissions(missions, events).map(({ id }) => id);
  expect(left(skips)).toEqual(["chores"]);
  expect(
    left([...skips, event("c", { verb: "undone", reverts: "a" })]),
  ).toHaveLength(2);
});
