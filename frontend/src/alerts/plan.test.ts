import { instantOf, planOf, type AlertWorld } from "@/alerts/plan";
import type { Alert, AlertRules } from "@/alerts/types";
import type { EngineEvent, EngineMission, EnginePlace } from "@/engine";
import { deriveWorld } from "@/engine";
import { addDays, localDateTime, timeOf } from "@/engine/time";
import { seed } from "@/mocks/db";
import { describe, expect, it } from "vitest";

const RULES: AlertRules = {
  minutes_before: 15,
  quiet_from: "22:00",
  quiet_to: "07:00",
};
const NEVER_QUIET = { ...RULES, quiet_from: "00:00", quiet_to: "00:00" };

const mission = (
  id: string,
  fields: Partial<EngineMission>,
): EngineMission => ({
  id,
  title: id,
  kind: "main",
  place: null,
  starts_on: "2027-01-04",
  ends_on: null,
  due_on: null,
  window_start: null,
  window_end: null,
  recurrence: { type: "daily", every: 1 },
  overrides: [],
  after: [],
  ...fields,
});
const once = (id: string, fields: Partial<EngineMission>) =>
  mission(id, { recurrence: { type: "once" }, ...fields });
/** A day of a roster. */
const day = (date: string, start: string | null, end: string | null) => ({
  date,
  window_start: start,
  window_end: end,
  cancelled: false,
});
const event = (
  verb: EngineEvent["verb"],
  id: string,
  occurrence_date: string,
  occurred_at: string,
): EngineEvent => ({
  id: `${verb} ${id} ${occurrence_date}`,
  verb,
  mission: id,
  occurrence_date,
  occurred_at,
  reverts: null,
});

/** `now` is on the user's clock. The first of these days is a Monday. */
function world(now: string, fields: Partial<AlertWorld>): AlertWorld {
  const timezone = fields.timezone ?? "UTC";
  return {
    now: new Date(instantOf(now, timezone)).toISOString(),
    timezone,
    missions: [],
    places: [],
    events: [],
    ...fields,
  };
}

/** Each alert in one line, with its time on the user's clock. */
const lines = (alerts: Alert[], timezone = "UTC") =>
  alerts.map(({ mission_id, kind, at, about }) =>
    [localDateTime(at, timezone), mission_id, kind, about].join(" "),
  );
const plan = (from: AlertWorld, rules = RULES) =>
  lines(planOf(from, rules), from.timezone);

describe("the sample world", () => {
  const { missions, places } = seed();
  const names = new Map(missions.map(({ id, title }) => [id, title]));
  const timezone = "Asia/Kolkata";
  const sample = (now: string, events: EngineEvent[] = []) =>
    planOf(world(now, { missions, places, events, timezone }), RULES).map(
      ({ at, mission_id, kind }) =>
        `${localDateTime(at, timezone)} ${names.get(mission_id)} ${kind}`,
    );

  it("a week with a roster, a day off, a night and a lock", () => {
    // Tuesday's ferry is cancelled, and on Sunday there is no stall. On Thursday the
    // ferry has no end, so the stall is locked until I say that I took it. It opens
    // at nine all the same.
    expect(sample("2026-12-28T06:20")).toEqual([
      "2026-12-28T06:25 Catch the ferry starts",
      "2026-12-28T08:45 Open the market stall starts",
      "2026-12-29T08:45 Open the market stall starts",
      "2026-12-30T08:45 Open the market stall starts",
      "2026-12-30T13:45 Catch the ferry starts",
      "2026-12-31T08:00 Catch the ferry starts",
      "2026-12-31T08:45 Open the market stall starts",
      "2027-01-01T08:45 Open the market stall starts",
      "2027-01-01T21:15 Catch the ferry starts",
      "2027-01-01T21:45 Night market run starts",
      "2027-01-02T08:45 Open the market stall starts",
      "2027-01-02T21:45 Night market run starts",
    ]);
  });

  it("what is finished, skipped or on the way is not told", () => {
    const [ferry, stall] = missions.map(({ id }) => id);
    const at = "2026-12-28T00:55:00Z";
    for (const verb of ["started", "completed", "skipped"] as const) {
      const [first] = sample("2026-12-28T06:24", [
        event(verb, ferry, "2026-12-28", at),
      ]);
      expect(first).toBe("2026-12-28T08:45 Open the market stall starts");
    }
    const done = event("completed", stall, "2026-12-30", at);
    const undone = { ...done, id: "undone", verb: "undone", reverts: done.id };
    const wednesday = "2026-12-30T08:45 Open the market stall starts";
    expect(sample("2026-12-28T06:20", [done])).not.toContain(wednesday);
    expect(sample("2026-12-28T06:20", [done, undone as EngineEvent])).toContain(
      wednesday,
    );
  });
});

/** A place that is open from 10 to 17 on every day but Sunday. */
const OFFICE: EnginePlace = {
  id: "office",
  opening_rules: [{ days: [1, 2, 3, 4, 5, 6], open: "10:00", close: "17:00" }],
};

const TABLE: [
  what: string,
  now: string,
  world: Partial<AlertWorld>,
  rules: Partial<AlertRules>,
  alerts: string[],
][] = [
  [
    "the minutes before are mine to choose",
    "2027-01-04T08:00",
    { missions: [once("a", { window_start: "09:00" })] },
    { minutes_before: 30 },
    ["2027-01-04T08:30 a starts 2027-01-04T09:00"],
  ],
  [
    "a chore, and a mission for any time of the day, do not start",
    "2027-01-04T08:00",
    {
      missions: [
        once("a", { kind: "chore", window_start: "09:00" }),
        once("b", { kind: "exploration", window_start: "09:00" }),
        once("c", {}),
      ],
    },
    {},
    [],
  ],
  [
    "a night over midnight belongs to the day on which it starts",
    "2027-01-04T21:00",
    {
      missions: [
        mission("a", {
          recurrence: { type: "roster" },
          overrides: [
            day("2027-01-04", "23:30", "02:00"),
            day("2027-01-06", "00:10", "02:00"),
          ],
        }),
      ],
    },
    {},
    [
      "2027-01-04T23:15 a starts 2027-01-04T23:30",
      "2027-01-05T23:55 a starts 2027-01-06T00:10",
    ],
  ],

  // Quiet hours
  [
    "in the quiet hours only what starts in them is told, or as they end",
    "2027-01-04T21:00",
    {
      missions: [
        "22:05",
        "02:00",
        "06:59",
        "07:00",
        "07:01",
        "07:10",
        "07:20",
      ].map((window_start) =>
        once(window_start, {
          window_start,
          starts_on: window_start > "12" ? "2027-01-04" : "2027-01-05",
        }),
      ),
    },
    {},
    [
      "2027-01-04T21:50 22:05 starts 2027-01-04T22:05",
      "2027-01-05T01:45 02:00 starts 2027-01-05T02:00",
      "2027-01-05T06:44 06:59 starts 2027-01-05T06:59",
      "2027-01-05T06:45 07:00 starts 2027-01-05T07:00",
      "2027-01-05T07:00 07:01 starts 2027-01-05T07:01",
      "2027-01-05T07:00 07:10 starts 2027-01-05T07:10",
      "2027-01-05T07:05 07:20 starts 2027-01-05T07:20",
    ],
  ],
  [
    "quiet hours within a day",
    "2027-01-04T12:00",
    {
      missions: [
        once("in", { window_start: "14:00" }),
        once("due", { window_end: "13:30" }),
        once("at the end", { window_end: "15:00" }),
      ],
    },
    { quiet_from: "13:00", quiet_to: "15:00" },
    [
      "2027-01-04T13:45 in starts 2027-01-04T14:00",
      "2027-01-04T15:00 due overdue 2027-01-04T13:30",
      "2027-01-04T15:00 at the end overdue 2027-01-04T15:00",
    ],
  ],
  [
    "the same time twice is never quiet",
    "2027-01-04T21:00",
    { missions: [once("a", { due_on: "2027-01-04" })] },
    { quiet_from: "08:00", quiet_to: "08:00" },
    ["2027-01-05T00:00 a overdue 2027-01-05T00:00"],
  ],

  // Overdue
  [
    "a main mission is overdue once, and a day without a time ends in the night",
    "2027-01-04T12:00",
    {
      missions: [
        once("a", { due_on: "2027-01-06", window_end: "17:00" }),
        once("b", { due_on: "2027-01-05" }),
        once("c", { due_on: "2027-01-05", kind: "chore" }),
        once("long ago", { starts_on: "2026-12-01", due_on: "2026-12-05" }),
        once("later", { due_on: "2027-01-20" }),
        // One that repeats is missed, and never overdue.
        mission("d", { window_end: "17:00" }),
      ],
    },
    {},
    [
      "2027-01-06T07:00 b overdue 2027-01-06T00:00",
      "2027-01-06T17:00 a overdue 2027-01-06T17:00",
    ],
  ],
  [
    "a closed place puts it off until it opens",
    "2027-01-09T16:00", // Saturday
    {
      places: [OFFICE],
      missions: [
        once("a", {
          place: "office",
          window_end: "17:00",
          starts_on: "2027-01-09",
        }),
      ],
    },
    {},
    ["2027-01-11T10:00 a overdue 2027-01-09T17:00"],
  ],
  [
    "nobody is sent to a door that is closed",
    "2027-01-04T08:00",
    {
      places: [OFFICE],
      missions: [
        once("closed", { place: "office", window_start: "09:00" }),
        once("open", { place: "office", window_start: "10:00" }),
      ],
    },
    {},
    ["2027-01-04T09:45 open starts 2027-01-04T10:00"],
  ],
  [
    "one that is on the way, or waits for one that never ends, is not overdue",
    "2027-01-04T12:00",
    {
      missions: [
        once("a", { window_end: "17:00" }),
        once("b", { window_end: "17:00", after: ["first"] }),
        once("first", { kind: "chore" }),
      ],
      events: [event("started", "a", "2027-01-04", "2027-01-04T11:00:00Z")],
    },
    {},
    [],
  ],

  [
    "one that waits is overdue when the other is over",
    "2027-01-04T12:00",
    {
      missions: [
        once("a", { window_end: "17:00", after: ["first"] }),
        mission("first", { kind: "chore", window_end: "19:00" }),
      ],
    },
    {},
    ["2027-01-04T19:00 a overdue 2027-01-04T17:00"],
  ],

  // Unlocked
  [
    "a mission opens when the one before it is over, with little time left",
    "2027-01-04T08:00",
    {
      missions: [
        mission("first", {
          kind: "chore",
          window_start: "09:00",
          window_end: "12:00",
          ends_on: "2027-01-05",
        }),
        once("short", { kind: "chore", window_end: "13:59", after: ["first"] }),
        once("long", { kind: "chore", window_end: "14:00", after: ["first"] }),
        once("over", { kind: "chore", window_end: "12:00", after: ["first"] }),
        // It is unlocked at noon, and opens later by the clock.
        once("not yet", {
          kind: "chore",
          window_start: "12:30",
          window_end: "13:30",
          after: ["first"],
        }),
      ],
    },
    {},
    ["2027-01-04T12:00 short opens 2027-01-04T13:59"],
  ],
  [
    "it opens when the last one is over",
    "2027-01-04T08:00",
    {
      missions: [
        mission("one", { kind: "chore", window_end: "11:00" }),
        mission("two", { kind: "chore", window_end: "12:00" }),
        mission("a", {
          kind: "chore",
          window_end: "13:00",
          ends_on: "2027-01-05",
          after: ["one", "two"],
        }),
      ],
    },
    {},
    [
      "2027-01-04T12:00 a opens 2027-01-04T13:00",
      "2027-01-05T12:00 a opens 2027-01-05T13:00",
    ],
  ],
  [
    "one that has no end opens the next with its day",
    "2027-01-04T21:00",
    {
      missions: [
        mission("first", { kind: "chore", ends_on: "2027-01-04" }),
        once("a", {
          kind: "chore",
          due_on: "2027-01-05",
          window_end: "01:30",
          after: ["first"],
        }),
        once("until 7:30", {
          kind: "chore",
          due_on: "2027-01-05",
          window_end: "07:30",
          after: ["first"],
        }),
      ],
    },
    { quiet_from: "01:00", quiet_to: "05:00" },
    ["2027-01-05T00:00 a opens 2027-01-05T01:30"],
  ],
  [
    "one that opens in the quiet hours waits, or is dropped when it closes",
    "2027-01-04T21:00",
    {
      missions: [
        mission("first", {
          kind: "chore",
          window_start: "05:00",
          window_end: "06:00",
          starts_on: "2027-01-05",
          ends_on: "2027-01-05",
        }),
        ...["07:00", "07:30"].map((window_end) =>
          once(window_end, {
            kind: "chore",
            starts_on: "2027-01-05",
            window_end,
            after: ["first"],
          }),
        ),
      ],
    },
    {},
    ["2027-01-05T07:00 07:30 opens 2027-01-05T07:30"],
  ],
  [
    "somebody has just finished the one before it",
    "2027-01-04T12:30",
    {
      missions: [
        once("first", { kind: "chore" }),
        once("short", { kind: "chore", window_end: "14:00", after: ["first"] }),
        once("long", { kind: "chore", window_end: "15:00", after: ["first"] }),
        once("free", { kind: "chore", window_end: "14:00" }),
      ],
      events: [
        event("completed", "first", "2027-01-04", "2027-01-04T12:29:30Z"),
      ],
    },
    {},
    ["2027-01-04T12:30 short opens 2027-01-04T14:00"],
  ],
  [
    "it was finished a while ago",
    "2027-01-04T12:30",
    {
      missions: [
        once("first", { kind: "chore" }),
        once("a", { kind: "chore", window_end: "14:00", after: ["first"] }),
      ],
      events: [
        event("completed", "first", "2027-01-04", "2027-01-04T12:20:00Z"),
      ],
    },
    {},
    [],
  ],
  [
    "a main mission starts at its time, also when I forgot to finish the one before",
    "2027-01-04T08:00",
    {
      missions: [
        once("first", { kind: "chore" }),
        once("a", { window_start: "09:00", after: ["first"] }),
      ],
    },
    {},
    ["2027-01-04T08:45 a starts 2027-01-04T09:00"],
  ],

  // The clock changes
  [
    "the hour that is left out in spring",
    "2027-03-27T12:00",
    {
      timezone: "Europe/Lisbon",
      missions: [
        mission("a", {
          starts_on: "2027-03-27",
          ends_on: "2027-03-29",
          window_start: "08:00",
          window_end: "08:30",
        }),
        // The clock goes from 0:59 to 2:00, so this one starts at 2:00.
        once("b", { starts_on: "2027-03-28", window_start: "01:30" }),
      ],
    },
    {},
    [
      "2027-03-28T00:45 b starts 2027-03-28T01:30",
      "2027-03-28T07:45 a starts 2027-03-28T08:00",
      "2027-03-29T07:45 a starts 2027-03-29T08:00",
    ],
  ],
  [
    "the hour that comes twice in autumn",
    "2027-10-30T12:00",
    {
      timezone: "Europe/Lisbon",
      missions: [
        once("a", { starts_on: "2027-10-31", window_start: "01:30" }),
        once("b", { starts_on: "2027-10-31", window_start: "02:10" }),
      ],
    },
    {},
    [
      "2027-10-31T01:15 a starts 2027-10-31T01:30",
      "2027-10-31T01:55 b starts 2027-10-31T02:10",
    ],
  ],

  // What was due a moment ago
  [
    "one that was due in the last two minutes may be new to the server",
    "2027-01-04T09:01",
    {
      missions: [
        once("a", { window_start: "09:15" }),
        once("b", { window_start: "09:14" }),
      ],
    },
    {},
    ["2027-01-04T09:00 a starts 2027-01-04T09:15"],
  ],
];

describe("a plan", () => {
  it.each(TABLE)("%s", (_what, now, fields, rules, expected) => {
    expect(plan(world(now, fields), { ...RULES, ...rules })).toEqual(expected);
  });

  it("the clock that changes moves the instant and not the time", () => {
    const missions = [
      mission("a", {
        starts_on: "2027-03-27",
        ends_on: "2027-03-28",
        window_start: "08:00",
      }),
    ];
    const timezone = "Europe/Lisbon";
    const alerts = planOf(
      world("2027-03-27T07:00", { missions, timezone }),
      RULES,
    );
    expect(alerts.map(({ at }) => at)).toEqual([
      "2027-03-27T07:45:00.000Z",
      "2027-03-28T06:45:00.000Z",
    ]);
  });

  it("the hour that comes twice counts from its first time", () => {
    const at = (local: string) =>
      new Date(instantOf(local, "Europe/Lisbon")).toISOString();
    expect(at("2027-10-31T01:30")).toBe("2027-10-31T00:30:00.000Z");
    expect(at("2027-03-28T01:30")).toBe("2027-03-28T01:00:00.000Z");
    expect(at("2027-03-28T02:00")).toBe("2027-03-28T01:00:00.000Z");
    // Half an hour, on an island that does it that way.
    const howe = instantOf("2027-10-03T02:15", "Australia/Lord_Howe");
    expect(new Date(howe).toISOString()).toBe("2027-10-02T15:30:00.000Z");
  });

  it("looks 7 days ahead, and has at most 60 alerts, the first ones", () => {
    const missions = Array.from({ length: 10 }, (_, hour) =>
      mission(`${hour}`, { window_start: `1${hour}:00` }),
    );
    const alerts = plan(world("2027-01-04T08:00", { missions }));
    expect(alerts).toHaveLength(60);
    expect(alerts.at(-1)).toContain("2027-01-09T18:45");
    const two = missions.slice(0, 2);
    expect(plan(world("2027-01-04T10:00", { missions: two })).at(-1)).toContain(
      "2027-01-11T09:45",
    );
  });

  it("has one alert for each mission and kind on a day", () => {
    // Both turns close on Tuesday, and both unlock late.
    const missions = [
      mission("first", {
        kind: "chore",
        recurrence: { type: "roster" },
        overrides: [
          day("2027-01-04", "22:00", "23:30"),
          day("2027-01-05", "10:00", "19:00"),
        ],
      }),
      mission("a", {
        kind: "chore",
        recurrence: { type: "roster" },
        overrides: [
          day("2027-01-04", "22:30", "01:00"),
          day("2027-01-05", "12:00", "20:00"),
        ],
        after: ["first"],
      }),
    ];
    expect(plan(world("2027-01-04T20:00", { missions }), NEVER_QUIET)).toEqual([
      "2027-01-04T23:30 a opens 2027-01-05T01:00",
    ]);
  });
});

/** Numbers that look random, and are the same each time. */
function numbers(start: number) {
  let state = start;
  return (below: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return (state >>> 16) % below;
  };
}

const timeOn = (item: EngineMission, date: string | null) =>
  (item.overrides.find((other) => other.date === date) ?? item).window_start;

/**
 * The slow way to the same answer: look at the engine at every quarter of an
 * hour of a week, and write down each change that matters.
 */
function watched(from: AlertWorld): string[] {
  const start = Date.parse(from.now);
  const end = start + 7 * 24 * 60 * 60_000;
  const alone = from.missions.map((item) => ({ ...item, after: [] }));
  const derive = (ms: number, missions = from.missions) =>
    deriveWorld({ ...from, missions, now: new Date(ms).toISOString() });
  const seen = new Map<string, string>();
  const tell = (id: string, kind: string, at: number, about: string) => {
    const key = `${id} ${kind} ${about.slice(0, 10)}`;
    if (seen.has(key) || at <= start - 120_000 || at >= end) return;
    const local = localDateTime(new Date(at).toISOString(), "UTC");
    seen.set(key, `${local} ${id} ${kind} ${about}`);
  };
  // From three days before, because a mission becomes overdue only once.
  const overdue = new Set<string>();
  for (
    let ms = start - 3 * 24 * 60 * 60_000;
    ms <= end + 15 * 60_000;
    ms += 15 * 60_000
  ) {
    const [now, before, free] = [
      derive(ms),
      derive(ms - 60_000),
      derive(ms, alone),
    ];
    const clock = localDateTime(new Date(ms).toISOString(), "UTC");
    for (const item of from.missions) {
      const { id, kind } = item;
      const [is, was, own] = [now[id], before[id], free[id]];
      const starts = own.status === "available" && own.starts_at === clock;
      if (kind === "main" && starts && timeOn(item, own.occurrence_date))
        tell(id, "starts", ms - 15 * 60_000, clock);
      const left = is.ends_at ? Date.parse(`${is.ends_at}:00Z`) - ms : Infinity;
      const opens = was.reason === "waiting_for" && is.status === "available";
      if (opens && left < 2 * 60 * 60_000) tell(id, "opens", ms, is.ends_at!);
      if (is.status !== "overdue" || overdue.has(id)) continue;
      overdue.add(id);
      if (kind === "main") tell(id, "overdue", ms, is.ends_at!);
    }
  }
  return [...seen.values()].sort();
}

it("says what the engine says in a week of quarters, in random worlds", () => {
  const random = numbers(4);
  let total = 0;
  for (let round = 0; round < 5; round++) {
    const time = () =>
      `${String(random(24)).padStart(2, "0")}:${["00", "15", "30", "45"][random(4)]}`;
    const maybe = <T>(value: () => T) => (random(3) ? value() : null);
    const missions = Array.from({ length: 6 }, (_, index) => {
      const type = (["once", "daily", "weekly", "roster"] as const)[random(4)];
      const starts_on = addDays("2027-01-04", random(6) - 2);
      return mission(`m${index}`, {
        kind: random(3) ? "main" : "chore",
        place: random(3) ? null : "office",
        starts_on,
        window_start: maybe(time),
        window_end: maybe(time),
        due_on:
          type === "once" && random(2) ? addDays(starts_on, random(5)) : null,
        recurrence:
          type === "daily"
            ? { type, every: 1 + random(3) }
            : type === "weekly"
              ? { type, every: 1, days: [1, 3, 5] }
              : { type },
        overrides:
          type === "roster"
            ? [0, 1, 3, 4].map((days) =>
                day(addDays("2027-01-04", days), maybe(time), maybe(time)),
              )
            : [],
        after: Array.from({ length: index }, (_, other) => `m${other}`).filter(
          () => !random(3),
        ),
      });
    });
    const events = missions
      .filter(() => !random(4))
      .map(({ id }) =>
        event("completed", id, "2027-01-04", "2027-01-04T06:00:00Z"),
      );
    const from = world("2027-01-04T08:00", {
      missions,
      events,
      places: [OFFICE],
    });
    const alerts = plan(from, NEVER_QUIET).sort();
    expect(alerts, `round ${round}`).toEqual(watched(from));
    total += alerts.length;
    // With quiet hours, nothing falls into them but what starts there.
    for (const { kind, at, about } of planOf(from, RULES)) {
      const quiet = (text: string) => text >= "22:00" || text < "07:00";
      if (quiet(timeOf(localDateTime(at, "UTC"))))
        expect([
          kind,
          quiet(timeOf(about)) || timeOf(about) === "07:00",
        ]).toEqual(["starts", true]);
    }
  }
  expect(total).toBeGreaterThan(30);
}, 30_000);
