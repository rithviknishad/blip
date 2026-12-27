import {
  chapterCommands,
  chapterFormSchema,
  chapterFormValues,
  movedEnd,
} from "@/components/Chapter/chapterFormSchema";
import { testWorldWithChapter } from "@/components/Chapter/fixtures";
import { itineraryOf, startTime } from "@/components/Chapter/itinerary";
import {
  chapterNumber,
  nextMoment,
  reopened,
} from "@/components/Chapter/moments";
import { summaryOf } from "@/components/Chapter/summary";
import type { Completion } from "@/progress/progress";
import type { WorldChapter } from "@/world/types";
import { describe, expect, it } from "vitest";

const world = testWorldWithChapter();
const [festival] = world.chapters;
const idOf = (title: string) =>
  world.missions.find((mission) => mission.title === title)!.id;

const STRING = "Buy string for the lanterns";
const JETTY = "Hang lanterns at the jetty";
const SHOW = "Watch the light show";
const NETS = "Sketch the fishing nets";

describe("the days of a chapter", () => {
  const plan = (missions = world.missions) =>
    itineraryOf(festival, missions).map(({ date, missions: on }) => [
      date,
      on.map((mission) => [mission.title, startTime(mission)]),
    ]);

  it("have its missions in the order of the clock, and no others", () => {
    expect(plan()).toEqual([
      [
        "2026-12-28",
        [
          [STRING, null],
          [NETS, null],
          [JETTY, "16:00"],
        ],
      ],
      ["2026-12-30", [[SHOW, "19:00"]]],
    ]);
  });

  it("have one that repeats on the day of its turn, at the time of that day", () => {
    const missions = world.missions.map((mission) =>
      mission.title === NETS
        ? {
            ...mission,
            starts_on: "2026-12-01",
            recurrence: { type: "daily" as const, every: 1 },
            overrides: [
              {
                date: "2026-12-29",
                window_start: "08:00",
                window_end: null,
                cancelled: false,
              },
            ],
            derived: { ...mission.derived, occurrence_date: "2026-12-29" },
          }
        : mission,
    );
    expect(plan(missions)[1]).toEqual(["2026-12-29", [[NETS, "08:00"]]]);
  });
});

describe("the summary", () => {
  let count = 0;
  const done = (title: string, fields: Partial<Completion> = {}) => {
    count++;
    return {
      id: `event-${count}`,
      command_id: `command-${count}`,
      mission: idOf(title),
      kind: "main",
      occurrence_date: "2026-12-28",
      occurred_at: `2026-12-28T10:0${count}:00Z`,
      ...fields,
    } as Completion;
  };
  const skipped = (title: string) =>
    world.missions.map((mission) =>
      mission.title === title
        ? {
            ...mission,
            derived: { ...mission.derived, status: "skipped" as const },
          }
        : mission,
    );

  it("adds up what was finished, and names what was not", () => {
    const string = done(STRING, { kind: "chore" });
    const summary = summaryOf(festival, skipped(JETTY), [
      done(NETS, { kind: "exploration", optional: true }),
      string,
      // The same one from another device, and one of no chapter.
      { ...string, id: "twice", command_id: "twice" },
      done("Catch the ferry"),
    ]);
    expect(summary).toMatchObject({
      must: { done: 1, total: 3 },
      optional: { done: 1, total: 1 },
      places: 2,
      points: 20 + 10 + 10,
      skipped: [JETTY],
      open: [SHOW],
    });
    expect(summary.distance_m).toBeGreaterThan(1500);
    expect(summary.distance_m).toBeLessThan(3000);
  });

  it("goes from place to place in the order of the clock, not of the list", () => {
    const at = (title: string, minute: number) =>
      done(title, { occurred_at: `2026-12-28T10:${minute}:00Z` });
    const there = summaryOf(festival, world.missions, [
      at(NETS, 30),
      at(STRING, 10),
      at(JETTY, 20),
    ]);
    const direct = summaryOf(festival, world.missions, [
      at(NETS, 10),
      at(STRING, 20),
      at(JETTY, 30),
    ]);
    expect(there.distance_m).toBeGreaterThan(direct.distance_m);
  });

  it("of nothing is empty", () => {
    expect(summaryOf(festival, world.missions, [])).toMatchObject({
      must: { done: 0, total: 3 },
      places: 0,
      distance_m: 0,
      points: 0,
      skipped: [],
    });
  });
});

describe("its moments", () => {
  const nothing = { opened: [], finished: [] };
  const seen = { opened: [festival.id], finished: [] };
  const over: WorldChapter = {
    ...festival,
    derived: { ...festival.derived, status: "finished", in_focus: false },
  };
  const next = { ...festival, id: "next" };

  it("begins once on a device", () => {
    expect(nextMoment(world, nothing)).toEqual({
      type: "opening",
      chapter: festival,
    });
    expect(nextMoment(world, seen)).toBeNull();
    expect(nextMoment({ chapters: [], focus: null }, nothing)).toBeNull();
  });

  it("ends once, and before another one begins", () => {
    const both = { chapters: [next, over], focus: next };
    expect(nextMoment(both, seen)?.type).toBe("ending");
    const told = { ...seen, finished: [festival.id] };
    expect(nextMoment(both, told)).toEqual({ type: "opening", chapter: next });
  });

  it("ends without a word where nobody saw it begin", () => {
    expect(nextMoment({ chapters: [over], focus: null }, nothing)).toBeNull();
  });

  it("ends again when it was opened again", () => {
    const told = { ...seen, finished: [festival.id] };
    expect(reopened([over], told)).toEqual([]);
    expect(reopened([festival], told)).toEqual([festival.id]);
  });

  it("has a number by its first day", () => {
    const before = { ...festival, id: "before", starts_on: "2026-12-01" };
    const all = [festival, before];
    expect(all.map((one) => chapterNumber(all, one))).toEqual([2, 1]);
  });
});

describe("the form", () => {
  const values = chapterFormValues(festival, "2026-12-28");
  const chapter_id = festival.id;
  const problems = (fields: Partial<typeof values>) => {
    const checked = chapterFormSchema(festival).safeParse({
      ...values,
      ...fields,
    });
    return checked.error?.issues.map(({ path, message }) => [
      path.join("."),
      message,
    ]);
  };

  it("sends nothing when nothing changed", () => {
    expect(chapterCommands(values, festival)).toEqual([]);
  });

  it("makes a new one, which begins today", () => {
    const fresh = chapterFormValues(undefined, "2026-12-28");
    expect(chapterCommands({ ...fresh, title: " Exam month " })).toEqual([
      {
        name: "create_chapter",
        args: {
          title: "Exam month",
          starts_on: "2026-12-28",
          ends_on: null,
          checklist: [],
        },
      },
    ]);
  });

  it("moves the whole chapter with its first day", () => {
    const later = { ...values, starts_on: "2026-12-30", ends_on: "2027-01-01" };
    expect(chapterCommands(later, festival)).toEqual([
      { name: "move_chapter", args: { chapter_id, days: 2 } },
    ]);
    expect(movedEnd(festival, "2026-12-30")).toBe("2027-01-01");
  });

  it("then changes what is still different", () => {
    const longer = {
      ...values,
      starts_on: "2026-12-27",
      checklist: ["Tea"],
      title: "Lights",
    };
    expect(chapterCommands(longer, festival)).toEqual([
      { name: "move_chapter", args: { chapter_id, days: -1 } },
      {
        name: "update_chapter",
        args: {
          chapter_id,
          title: "Lights",
          ends_on: "2026-12-30",
          checklist: ["Tea"],
        },
      },
    ]);
  });

  it("counts from where the chapter is now, when an agent has moved it", () => {
    const now = { ...festival, starts_on: "2026-12-29", ends_on: "2026-12-31" };
    const later = { ...values, starts_on: "2026-12-30", ends_on: "2027-01-01" };
    expect(chapterCommands(later, festival, now)).toEqual([
      { name: "move_chapter", args: { chapter_id, days: 1 } },
    ]);
    // What I have not touched is not sent back.
    expect(chapterCommands(values, festival, now)).toEqual([]);
    expect(
      chapterCommands({ ...values, title: "Lights" }, festival, now),
    ).toEqual([
      { name: "update_chapter", args: { chapter_id, title: "Lights" } },
    ]);
  });

  it("leaves the missions where they are when I say so", () => {
    const alone = { ...values, starts_on: "2026-12-27", move: false };
    expect(chapterCommands(alone, festival)).toEqual([
      {
        name: "update_chapter",
        args: { chapter_id, starts_on: "2026-12-27" },
      },
    ]);
  });

  it("does nothing with a date that is half typed", () => {
    expect(movedEnd(festival, "")).toBeNull();
    expect(movedEnd(festival, "0002-12-28")).toBeNull();
  });

  it.each([
    [{ title: " " }, "title", "chapter:validation.title_required"],
    [{ ends_on: "2026-12-27" }, "ends_on", "chapter:validation.ends_on_early"],
    [
      { checklist: ["Tea", "tea"] },
      "checklist",
      "chapter:validation.item_twice",
    ],
    [
      { starts_on: "2028-01-01", ends_on: "" },
      "starts_on",
      "chapter:validation.days",
    ],
  ])("says what is wrong: %o", (fields, field, message) => {
    expect(problems(fields)).toEqual([[field, message]]);
  });
});
