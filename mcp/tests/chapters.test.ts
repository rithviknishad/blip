import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FERRY,
  PARCEL,
  place,
  start,
  type Agent,
  type World,
} from "./setup.ts";
import { seed } from "@/mocks/db";

const FESTIVAL = "a0000000-0000-4000-8000-000000000001";
const PIER = "20000000-0000-4000-8000-000000000022";

let world: World;
let agent: Agent;
beforeEach(async () => {
  world = await start();
  world.api.db.reset(seed(true));
  agent = await world.connect();
});
afterEach(() => world.close());

const state = () => world.api.db.state;
const inside = (id: string) =>
  state().missions.filter(({ chapter }) => chapter === id);
const list = (id = FESTIVAL) =>
  [...state().chapters, ...state().missions]
    .find((owner) => owner.id === id)!
    .checklist.map(({ text, ticked_for }) => [text, ticked_for]);

describe("reading", () => {
  it("the day has the chapter in focus, and why its missions come first", async () => {
    const day = await agent.ok("get_day");
    expect(day.chapter).toEqual({
      id: FESTIVAL,
      title: "Lantern festival",
      status: "running",
      in_focus: true,
      starts_on: "2026-12-28",
      ends_on: "2026-12-30",
      must_be_done: "0 of 3",
      optional: "0 of 1",
      checklist: [
        { text: "Paper lanterns", ticked: true },
        { text: "Camera with a full battery", ticked: false },
        { text: "Warm jacket", ticked: false },
      ],
    });
    world.clock.now = new Date("2026-12-28T20:00:00+05:30");
    const evening = await agent.ok("get_day");
    expect(evening.objective).toMatchObject({
      title: "Sketch the fishing nets",
      because: "It can be done now, and belongs to the chapter in focus.",
    });

    world.api.db.reset();
    expect((await agent.ok("get_day")).chapter).toBeNull();
  });

  it("a chapter shows its missions in the order of their days", async () => {
    const chapter = await agent.ok("get_chapter", { chapter_id: FESTIVAL });
    expect(
      chapter.missions.map(({ title }: { title: string }) => title),
    ).toEqual([
      "Buy string for the lanterns",
      "Sketch the fishing nets",
      "Hang lanterns at the jetty",
      "Watch the light show",
    ]);
    const pier = chapter.missions.find(({ id }: { id: string }) => id === PIER);
    expect(pier).toMatchObject({
      status: "locked",
      place: { name: "Harbour ferry jetty" },
      checklist: [
        { text: "Scissors", ticked: false },
        { text: "Step ladder", ticked: false },
      ],
    });
    expect(pier).not.toHaveProperty("chapter");
  });

  it("lists them by status, the focused one first", async () => {
    await agent.ok("add_chapter", {
      title: "Exam month",
      starts_on: "2027-01-04",
    });
    const all = await agent.ok("list_chapters");
    expect(all.results.map(({ title }: { title: string }) => title)).toEqual([
      "Lantern festival",
      "Exam month",
    ]);
    const coming = await agent.ok("list_chapters", { status: "coming" });
    expect(coming.total).toBe(1);
  });

  it("says when a chapter is not there", async () => {
    expect(await agent.refused("get_chapter", { chapter_id: FERRY })).toBe(
      "There is no chapter with this id. Find it with list_chapters.",
    );
  });
});

const trip = {
  title: "Lagoon weekend",
  starts_on: "2027-01-08",
  ends_on: "2027-01-10",
  checklist: ["Lens cloth", "Swimwear"],
  missions: [
    {
      ref: "new-1",
      title: "Reach the boathouse",
      kind: "main",
      window_end: "12:00",
    },
    {
      title: "Lunch by the water",
      kind: "main",
      place_id: place(2),
      window_start: "17:30",
      after: ["new-1"],
    },
    {
      title: "See the sunrise",
      kind: "exploration",
      starts_on: "2027-01-09",
      optional: true,
      checklist: ["Torch"],
    },
  ],
};

describe("a whole trip", () => {
  it("is added in one call, and one undo takes all of it back", async () => {
    const added = await agent.ok("add_chapter", trip);
    expect(added.done).toBe('Added "Lagoon weekend" with 3 missions.');
    const [chapter] = added.chapters;
    expect(chapter).toMatchObject({
      status: "coming",
      must_be_done: "0 of 2",
      optional: "0 of 1",
    });
    expect(
      chapter.missions.map(({ title, starts_on }: Record<string, string>) => [
        title,
        starts_on,
      ]),
    ).toEqual([
      ["Reach the boathouse", "2027-01-08"],
      ["Lunch by the water", "2027-01-08"],
      ["See the sunrise", "2027-01-09"],
    ]);
    const [reach, lunch] = inside(chapter.id);
    expect(lunch.after).toEqual([reach.id]);

    const undone = await agent.ok("undo", added.undo);
    expect(undone.done).toContain('adding "Lagoon weekend" (by an agent)');
    expect(state().chapters).toHaveLength(1);
    expect(state().missions).toHaveLength(12);
  });

  it("the same call again adds nothing twice", async () => {
    await agent.ok("add_chapter", trip);
    const again = await agent.ok("add_chapter", trip);
    expect(again.done).toContain("nothing was done twice");
    expect(state().chapters).toHaveLength(2);
    expect(state().missions).toHaveLength(15);
  });

  it("is all or nothing", async () => {
    const wrong = {
      ...trip,
      missions: [
        ...trip.missions,
        { title: "A", kind: "main", place_id: PARCEL },
      ],
    };
    expect(await agent.refused("add_chapter", wrong)).toBe(
      "Nothing was changed. Number 5: place: There is no such place.",
    );
    expect(state().chapters).toHaveLength(1);
    expect(state().missions).toHaveLength(12);
  });

  it.each([
    [
      { ends_on: "2027-01-01" },
      "ends_on: The last day is before the first day.",
    ],
    [
      { checklist: ["Socks", "socks"] },
      "checklist: This is on the list already.",
    ],
    [
      { missions: [{ title: "A", kind: "main", chapter_id: FESTIVAL }] },
      "There is no argument missions.0.chapter_id.",
    ],
    [
      {
        missions: [
          {
            title: "A",
            kind: "main",
            starts_on: "2027-01-08",
            due_on: "2027-01-01",
          },
        ],
      },
      "missions.0.due_on: The due date is before the start.",
    ],
  ])("says what is wrong: %o", async (fields, sentence) => {
    expect(await agent.refused("add_chapter", { ...trip, ...fields })).toBe(
      sentence,
    );
  });

  it("moves with what is not finished, and back", async () => {
    await agent.ok("complete_mission", {
      mission_id: "20000000-0000-4000-8000-000000000021",
    });
    const moved = await agent.ok("move_chapter", {
      chapter_id: FESTIVAL,
      starts_on: "2026-12-29",
    });
    expect(moved.done).toBe(
      'Moved "Lantern festival". It begins on 2026-12-29.',
    );
    expect(
      Object.fromEntries(
        inside(FESTIVAL).map(({ title, starts_on }) => [title, starts_on]),
      ),
    ).toEqual({
      "Buy string for the lanterns": "2026-12-28",
      "Hang lanterns at the jetty": "2026-12-29",
      "Sketch the fishing nets": "2026-12-29",
      "Watch the light show": "2026-12-31",
    });
    await agent.ok("undo", moved.undo);
    expect(state().chapters[0].starts_on).toBe("2026-12-28");
    expect(inside(FESTIVAL).map(({ starts_on }) => starts_on)).not.toContain(
      "2026-12-29",
    );
  });

  it("moves one more day when it is asked again, and never twice for one call", async () => {
    const to = (starts_on: string) =>
      agent.ok("move_chapter", { chapter_id: FESTIVAL, starts_on });
    const first = () => state().chapters[0].starts_on;
    await to("2026-12-29");
    expect((await to("2026-12-29")).done).toContain("nothing was done twice");
    expect(first()).toBe("2026-12-29");
    await to("2026-12-30");
    await to("2026-12-29");
    expect(first()).toBe("2026-12-29");
    // Back where it was, by the same words as at first.
    await to("2026-12-30");
    expect(first()).toBe("2026-12-30");
    // Too long ago for a repeat, and there is nothing to do.
    world.clock.now = new Date(world.clock.now.getTime() + 3_600_000);
    const same = await to("2026-12-30");
    expect(same).toMatchObject({ changed: false });
    expect(same.done).toContain("already");
  });

  it("asks before an undo takes away what the person did to a mission of it", async () => {
    const moved = await agent.ok("move_chapter", {
      chapter_id: FESTIVAL,
      starts_on: "2026-12-29",
    });
    await world.api.person(
      "PATCH",
      `mission/${PIER}/`,
      { starts_on: "2027-01-02" },
      { at: world.clock.now },
    );
    expect(await agent.refused("undo", moved.undo)).toContain(
      'changing "Hang lanterns at the jetty" (by the person)',
    );
    expect(inside(FESTIVAL).find(({ id }) => id === PIER)!.starts_on).toBe(
      "2027-01-02",
    );
  });

  it("asks before it takes the chapter of the person's own missions", async () => {
    const added = await agent.ok("add_chapter", trip);
    const chapter = added.chapters[0].id as string;
    await world.api.person(
      "PATCH",
      `mission/${PARCEL}/`,
      { chapter },
      { at: world.clock.now },
    );
    expect(await agent.refused("undo", added.undo)).toContain(
      'the chapter of "Post the parcel"',
    );
  });

  it("is deleted only after a yes, with or without its missions", async () => {
    const both = { chapter_id: FESTIVAL, with_missions: true };
    expect(
      await agent.refused("delete_chapter", { chapter_id: FESTIVAL }),
    ).toBe(
      'Nothing was deleted. Ask the person whether to delete "Lantern festival" (its missions, kept: 4), and after a clear yes send confirm: true.',
    );
    expect(await agent.refused("delete_chapter", both)).toContain(
      "deleted too: 4",
    );
    expect(state().chapters).toHaveLength(1);
    const deleted = await agent.ok("delete_chapter", {
      ...both,
      confirm: true,
    });
    expect(state().missions).toHaveLength(8);
    await agent.ok("undo", deleted.undo);
    expect(inside(FESTIVAL)).toHaveLength(4);
    await agent.ok("delete_chapter", { chapter_id: FESTIVAL, confirm: true });
    expect(state().chapters).toEqual([]);
    expect(state().missions).toHaveLength(12);
  });
});

describe("changing a chapter", () => {
  it("keeps the ticks of the items that stay", async () => {
    const changed = await agent.ok("update_chapter", {
      chapter_id: FESTIVAL,
      checklist: ["Tea", "Paper lanterns"],
    });
    expect(changed.chapters[0].checklist).toEqual([
      { text: "Tea", ticked: false },
      { text: "Paper lanterns", ticked: true },
    ]);
    const same = await agent.ok("update_chapter", {
      chapter_id: FESTIVAL,
      title: "Lantern festival",
      focus: true,
      checklist: ["Tea", "Paper lanterns"],
    });
    expect(same.changed).toBe(false);
  });

  it("ends one, opens it again, and gives the focus", async () => {
    const move = await agent.ok("add_chapter", {
      title: "Move house",
      starts_on: "2026-12-01",
    });
    const id = move.chapters[0].id as string;
    expect(move.chapters[0].in_focus).toBe(false);
    const focused = await agent.ok("update_chapter", {
      chapter_id: id,
      focus: true,
    });
    expect(focused.chapters[0].in_focus).toBe(true);
    const ended = await agent.ok("update_chapter", {
      chapter_id: id,
      ended: true,
    });
    expect(ended.chapters[0].status).toBe("finished");
    const again = await agent.ok("update_chapter", {
      chapter_id: id,
      ended: false,
    });
    expect(again.chapters[0].status).toBe("running");
  });

  it("puts a mission in, and takes it out", async () => {
    const into = await agent.ok("update_mission", {
      mission_id: PARCEL,
      chapter_id: FESTIVAL,
      optional: true,
    });
    expect(into.missions[0]).toMatchObject({
      chapter: { title: "Lantern festival" },
      optional: true,
    });
    const out = await agent.ok("update_mission", {
      mission_id: PARCEL,
      chapter_id: null,
    });
    expect(out.missions[0]).not.toHaveProperty("chapter");
    expect(out.missions[0]).not.toHaveProperty("optional");
  });
});

describe("ticking", () => {
  it("ticks by the words of the list, and says what is left", async () => {
    const ticked = await agent.ok("tick_items", {
      chapter_id: FESTIVAL,
      items: ["warm jacket"],
    });
    expect(ticked.done).toBe(
      'Ticked "Warm jacket" for "Lantern festival". Not ticked yet: 1.',
    );
    expect(list()).toEqual([
      ["Paper lanterns", "2026-12-28"],
      ["Camera with a full battery", null],
      ["Warm jacket", "2026-12-28"],
    ]);
    const twice = await agent.ok("tick_items", {
      chapter_id: FESTIVAL,
      items: ["Warm jacket", "Paper lanterns"],
    });
    expect(twice.changed).toBe(false);
    await agent.ok("tick_items", {
      mission_id: PIER,
      items: ["Scissors"],
    });
    expect(list(PIER)[0]).toEqual(["Scissors", "2026-12-28"]);
  });

  it("names the list when an item is not on it", async () => {
    expect(
      await agent.refused("tick_items", { mission_id: PIER, items: ["Rope"] }),
    ).toBe(
      '"Rope" is not on the list of "Hang lanterns at the jetty". It has: "Scissors", "Step ladder".',
    );
    expect(await agent.refused("tick_items", { items: ["Rope"] })).toContain(
      "mission_id",
    );
  });
});

describe("the history", () => {
  it("names a chapter, also one that is gone", async () => {
    await agent.ok("move_chapter", {
      chapter_id: FESTIVAL,
      starts_on: "2026-12-29",
    });
    await agent.ok("delete_chapter", { chapter_id: FESTIVAL, confirm: true });
    const { results } = await agent.ok("get_history");
    expect(
      results.map(({ what, chapter }: Record<string, unknown>) => [
        what,
        chapter,
      ]),
    ).toEqual([
      ["deleted", { id: FESTIVAL, title: "(deleted)" }],
      ["updated", { id: FESTIVAL, title: "(deleted)" }],
    ]);
  });
});
