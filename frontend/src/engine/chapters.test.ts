import {
  byFocus,
  deriveChapters,
  deriveWorld,
  isInBackground,
  listDate,
  shownItems,
  type ChapterMission,
  type DerivedStatus,
  type EngineChapter,
  type EngineEvent,
} from "@/engine";
import { describe, expect, it } from "vitest";

const timezone = "Asia/Kolkata";
/** Monday, 9:00 where the user is. */
const MONDAY = "2026-12-28T09:00:00+05:30";
const daily = { type: "daily", every: 1 } as const;

const chapter = (
  id: string,
  fields: Partial<EngineChapter> = {},
): EngineChapter => ({
  id,
  starts_on: "2026-12-28",
  ends_on: null,
  focused_at: null,
  ended_at: null,
  ...fields,
});

const mission = (
  id: string,
  fields: Partial<ChapterMission> = {},
): ChapterMission => ({
  id,
  title: id,
  kind: "main",
  place: null,
  starts_on: "2026-12-28",
  ends_on: null,
  due_on: null,
  window_start: null,
  window_end: null,
  recurrence: { type: "once" },
  overrides: [],
  after: [],
  chapter: "trip",
  optional: false,
  ...fields,
});

let count = 0;
const did = (
  verb: EngineEvent["verb"],
  id: string,
  day = "2026-12-28",
): EngineEvent => ({
  id: `event-${++count}`,
  verb,
  mission: id,
  occurrence_date: day,
  occurred_at: `${day}T08:00:00+05:30`,
  reverts: null,
});

function derive(
  chapters: EngineChapter[],
  missions: ChapterMission[] = [],
  events: EngineEvent[] = [],
  now = MONDAY,
) {
  const derived = deriveWorld({ missions, places: [], events, now, timezone });
  return deriveChapters({ chapters, missions, derived, now, timezone });
}

describe("the status of a chapter", () => {
  const status = (...args: Parameters<typeof derive>) =>
    derive(...args).trip?.status;
  const two = [mission("dinner"), mission("show")];

  it.each<[string, Partial<EngineChapter>, string]>([
    ["starts tomorrow", { starts_on: "2026-12-29" }, "coming"],
    ["starts today", {}, "running"],
    [
      "began long ago, without a last day",
      { starts_on: "2025-01-01" },
      "running",
    ],
    ["its last day is today", { ends_on: "2026-12-28" }, "running"],
    [
      "its last day was yesterday",
      { starts_on: "2026-12-26", ends_on: "2026-12-27" },
      "finished",
    ],
    ["the user ended it", { ended_at: MONDAY }, "finished"],
    [
      "the user ended it before it began",
      { starts_on: "2026-12-29", ended_at: MONDAY },
      "finished",
    ],
  ])("%s", (_, fields, expected) => {
    expect(status([chapter("trip", fields)])).toBe(expected);
    expect(status([chapter("trip", fields)], two)).toBe(expected);
  });

  it("is finished when all that must be done is done or skipped", () => {
    const events = [did("completed", "dinner")];
    expect(status([chapter("trip")], two, events)).toBe("running");
    events.push(did("skipped", "show"));
    expect(status([chapter("trip")], two, events)).toBe("finished");
    // One more, and it goes on.
    const more = [...two, mission("way home")];
    expect(status([chapter("trip")], more, events)).toBe("running");
  });

  it("does not wait for what is optional, and counts it apart", () => {
    const missions = [...two, mission("sketch", { optional: true })];
    const events = [did("completed", "dinner"), did("completed", "show")];
    expect(derive([chapter("trip")], missions, events).trip).toEqual({
      status: "finished",
      in_focus: false,
      must: { settled: 2, total: 2 },
      optional: { settled: 0, total: 1 },
    });
  });

  it("with only optional ones, runs until its last day is over", () => {
    const missions = [mission("sketch", { optional: true })];
    const events = [did("completed", "sketch")];
    const trip = chapter("trip", { ends_on: "2026-12-29" });
    expect(status([trip], missions, events)).toBe("running");
    const wednesday = "2026-12-30T00:01:00+05:30";
    expect(status([trip], missions, events, wednesday)).toBe("finished");
  });

  it("does not begin early because its preparations are done", () => {
    const trip = chapter("trip", { starts_on: "2026-12-30" });
    const events = [did("completed", "book")];
    expect(status([trip], [mission("book")], events)).toBe("coming");
  });

  it("waits for each turn of a repeating mission until its last day", () => {
    const missions = [mission("swim", { recurrence: daily })];
    const events = [did("completed", "swim")];
    const until = (ends_on: string | null) => chapter("trip", { ends_on });
    expect(status([until("2026-12-29")], missions, events)).toBe("running");
    expect(status([until(null)], missions, events)).toBe("running");
    // Nothing is left of it until the last day.
    expect(status([until("2026-12-28")], missions, events)).toBe("finished");
    const twoDays = [
      mission("swim", { recurrence: daily, ends_on: "2026-12-29" }),
    ];
    const tuesday = "2026-12-29T09:00:00+05:30";
    events.push(did("completed", "swim", "2026-12-29"));
    expect(status([until(null)], twoDays, events, tuesday)).toBe("finished");
  });

  it("an errand that is overdue is still to do", () => {
    const missions = [
      mission("parcel", { starts_on: "2026-12-26", window_end: "10:00" }),
    ];
    expect(derive([chapter("trip")], missions).trip?.must).toEqual({
      settled: 0,
      total: 1,
    });
  });

  it("midnight is the user's", () => {
    const trip = chapter("trip", { starts_on: "2026-12-29" });
    const at = (now: string) => status([trip], [], [], now);
    expect(at("2026-12-28T18:29:00Z")).toBe("coming");
    expect(at("2026-12-28T18:31:00Z")).toBe("running");
  });
});

describe("the focus", () => {
  const inFocus = (chapters: EngineChapter[], now?: string) =>
    Object.entries(derive(chapters, [], [], now))
      .filter(([, { in_focus }]) => in_focus)
      .map(([id]) => id);
  const move = chapter("move", { starts_on: "2026-12-01" });
  const trip = chapter("trip", { ends_on: "2026-12-29" });

  it("is on nothing while nothing runs", () => {
    expect(inFocus([])).toEqual([]);
    expect(inFocus([chapter("trip", { starts_on: "2027-01-01" })])).toEqual([]);
  });

  it("goes to the one that began last, and back when it is over", () => {
    expect(inFocus([move, trip], "2026-12-27T12:00:00+05:30")).toEqual([
      "move",
    ]);
    expect(inFocus([move, trip])).toEqual(["trip"]);
    expect(inFocus([trip, move])).toEqual(["trip"]);
    expect(inFocus([move, trip], "2026-12-30T00:01:00+05:30")).toEqual([
      "move",
    ]);
  });

  it("goes where the user puts it, until the next one begins", () => {
    const chosen = { ...move, focused_at: MONDAY };
    expect(inFocus([chosen, trip])).toEqual(["move"]);
    const next = chapter("exams", { starts_on: "2026-12-29" });
    expect(inFocus([chosen, trip, next], "2026-12-29T00:01:00+05:30")).toEqual([
      "exams",
    ]);
  });

  it("goes to the last one of two that were chosen within a minute", () => {
    const first = chapter("z", { focused_at: "2026-12-28T10:00:10+05:30" });
    const last = chapter("a", { focused_at: "2026-12-28T10:00:40+05:30" });
    expect(inFocus([first, last], "2026-12-28T10:01:00+05:30")).toEqual(["a"]);
  });

  it("was chosen before it began: that counts from its first day", () => {
    const early = { ...trip, focused_at: "2026-12-20T09:00:00+05:30" };
    expect(inFocus([early, move])).toEqual(["trip"]);
  });

  it("is on exactly one when two begin on the same day, whatever the order", () => {
    const [a, b] = [chapter("a"), chapter("b")];
    expect(inFocus([a, b])).toEqual(["b"]);
    expect(inFocus([b, a])).toEqual(["b"]);
  });
});

describe("what steps back for the focus", () => {
  const now = (
    status: DerivedStatus["status"],
    ends_at: string | null = null,
    of: string | null = null,
  ) =>
    isInBackground(
      { chapter: of, derived: { status, ends_at } as DerivedStatus },
      "trip",
      "2026-12-28",
    );

  it("nothing does without a focus", () => {
    const derived = { status: "available", ends_at: null } as DerivedStatus;
    expect(isInBackground({ chapter: null, derived }, null, "2026-12-28")).toBe(
      false,
    );
  });

  it.each<[string, boolean, boolean]>([
    ["its own mission", now("available", null, "trip"), false],
    ["a mission of another chapter", now("available", null, "move"), true],
    ["one that can wait", now("available"), true],
    ["one that runs out today", now("available", "2026-12-28T17:00"), false],
    ["one that is due today", now("available", "2026-12-29T00:00"), false],
    ["one that is due tomorrow", now("available", "2026-12-30T00:00"), true],
    ["one that is under way", now("active"), false],
    ["one that is overdue", now("overdue", "2026-12-20T10:00"), false],
    ["one that starts later today", now("upcoming"), false],
    ["one that is locked", now("locked"), true],
    [
      "one that is locked and due today",
      now("locked", "2026-12-28T19:00"),
      false,
    ],
  ])("%s", (_, actual, expected) => expect(actual).toBe(expected));

  it("its missions come first, and the rest keeps its order", () => {
    const rows = [
      { id: 1, chapter: null },
      { id: 2, chapter: "trip" },
      { id: 3, chapter: "move" },
      { id: 4, chapter: "trip" },
    ];
    const order = (focus: string | null) =>
      rows.toSorted(byFocus(focus)).map(({ id }) => id);
    expect(order("trip")).toEqual([2, 4, 1, 3]);
    expect(order(null)).toEqual([1, 2, 3, 4]);
  });
});

describe("a checklist", () => {
  const items = [
    { id: "a", text: "Bottle", ticked_for: "2026-12-28" },
    { id: "b", text: "Towel", ticked_for: null },
  ];
  const swim = mission("swim", { recurrence: daily });
  const shown = (events: EngineEvent[], now = MONDAY, one = swim) => {
    const input = { missions: [one], places: [], events, now, timezone };
    const derived = deriveWorld(input).swim!;
    const today = now.slice(0, 10);
    return {
      date: listDate(one, derived, today),
      ticked: shownItems({ ...one, checklist: items }, derived, today)
        .filter(({ ticked }) => ticked)
        .map(({ id }) => id),
    };
  };

  it("of a repeating mission is for the turn of now, and then for the next", () => {
    expect(shown([])).toEqual({ date: "2026-12-28", ticked: ["a"] });
    expect(shown([did("completed", "swim")])).toEqual({
      date: "2026-12-29",
      ticked: [],
    });
    expect(shown([], "2026-12-29T09:00:00+05:30")).toEqual({
      date: "2026-12-29",
      ticked: [],
    });
  });

  it("is for the next turn while there is none today", () => {
    const weekly = { type: "weekly", every: 1, days: [3] } as const;
    const wednesdays = mission("swim", {
      recurrence: { ...weekly, days: [...weekly.days] },
    });
    expect(shown([], MONDAY, wednesdays).date).toBe("2026-12-30");
  });

  it("of a mission that happens once, and of a chapter, keeps its ticks", () => {
    expect(
      shown([], "2027-02-01T09:00:00+05:30", mission("swim")).ticked,
    ).toEqual(["a"]);
    expect(
      shownItems({ checklist: items }, null, "2027-02-01").map(
        ({ ticked }) => ticked,
      ),
    ).toEqual([true, false]);
  });
});
