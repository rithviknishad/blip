/**
 * The tools. Their descriptions are written for agents: when to call one, what comes
 * back, and what to do next. The rules for missions and places come from the schemas of
 * the app's commands.
 */
import { askBlip } from "./ask.ts";
import {
  change,
  doneBefore,
  eventsBefore,
  eventText,
  findPlaces,
  notByAgents,
  REPEATED,
  unchanged,
  undoChange,
  unlockArea,
} from "./changes.ts";
import {
  chapterDetail,
  chapterView,
  eventView,
  missionDetail,
  missionView,
  placeView,
  reasonOf,
  whyNext,
} from "./views.ts";
import { plain, quoted, Refusal } from "./words.ts";
import { daysBetween } from "@/engine/time";
import type { Day, Session } from "./world.ts";
import { plainNext } from "@/ai/plainNext";
import { buildSnapshot } from "@/ai/snapshot";
import { aiCommandSchemas, sameItem } from "@/commands/schemas";
import { groupMissions } from "@/components/MissionList/groups";
import eventApi from "@/types/event/eventApi";
import { type ShownItem, shownItems } from "@/engine";
import { CHAPTER_STATUSES } from "@/engine/types";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

export interface Tool {
  name: string;
  title: string;
  description: string;
  input: z.ZodObject;
  /** What a client may tell the person before it calls the tool. */
  hints: { reads?: true; deletes?: true; outside?: true };
  run: (args: never, session: Session) => Promise<object>;
}

const tool = <Input extends z.ZodObject>(
  definition: Omit<Tool, "input" | "run"> & {
    input: Input;
    run: (args: z.output<Input>, session: Session) => Promise<object>;
  },
): Tool => definition;

/* Shared parts ---------------------------------------------------------- */

const commands = aiCommandSchemas;
const missionId = z
  .uuid()
  .describe("The id of a mission, from get_day or list_missions.");
const placeId = z.uuid().describe("The id of a place, from list_places.");
const missionPlace = z
  .uuid()
  .nullable()
  .optional()
  .describe(
    "The id of a saved place, from list_places or save_place. Null for no place.",
  );
const chapterId = z
  .uuid()
  .describe("The id of a chapter, from get_day or list_chapters.");
/** Where a new or a changed mission belongs. */
const missionChapter = z
  .uuid()
  .nullable()
  .optional()
  .describe(
    "The id of the chapter that it belongs to, from list_chapters. Null for none.",
  );
const confirm = z
  .boolean()
  .default(false)
  .describe("True only after the person said yes to deleting exactly this.");

const PAGE = 50;
const offset = z
  .int()
  .min(0)
  .default(0)
  .describe("How many to pass over, to read on in a long list.");

/** One page of a list, and where to read on. */
function pageOf<Item, View>(
  items: readonly Item[],
  from: number,
  view: (item: Item) => View,
) {
  const next = from + PAGE;
  return {
    total: items.length,
    results: items.slice(from, next).map(view),
    ...(next < items.length && { next_offset: next }),
  };
}

function missionIn(day: Day, id: string) {
  const mission = day.missions.find((item) => item.id === id);
  if (!mission)
    throw new Refusal(
      "There is no mission with this id. Find it with list_missions, or see with get_history whether it was deleted.",
    );
  return mission;
}

function placeIn(day: Day, id: string) {
  const place = day.places.find((item) => item.id === id);
  if (!place)
    throw new Refusal(
      "There is no place with this id. Find it with list_places.",
    );
  return place;
}

function chapterIn(day: Day, id: string) {
  const chapter = day.chapters.find((item) => item.id === id);
  if (!chapter)
    throw new Refusal(
      "There is no chapter with this id. Find it with list_chapters.",
    );
  return chapter;
}

/** Every mission, in the order of the list in the app. */
const inOrder = (day: Day) =>
  groupMissions(day, []).flatMap(({ missions }) => missions);

const has = (needle: string | undefined, ...texts: string[]) =>
  !needle ||
  texts.some((text) => text.toLowerCase().includes(needle.toLowerCase()));

/* Reading --------------------------------------------------------------- */

const reading = [
  tool({
    name: "get_day",
    title: "The day",
    description: `See the person's day. Call this first, and again when time has passed.

Returns the time on the person's clock, the objective (the one mission to do next, and "because" says why that one), the chapter in focus, and all of today's missions by status: active, overdue, available, upcoming, locked, missed, done, skipped. Each has its id, times, place, and "why" it has that status. Blip works these out itself, so repeat them and never work out a status or a time yourself.

Missions of other days are not here, and "other_missions" counts them: see list_missions.`,
    input: z.strictObject({}),
    hints: { reads: true },
    async run(_args, session) {
      const day = await session.day();
      // Not its missions: it keeps the first 60, and a full day has more.
      const { now, weekday, timezone } = buildSnapshot(day);
      // In the order of the app: what can be done now comes first.
      const today = inOrder(day).filter(({ derived }) =>
        derived.status === "done" || derived.status === "skipped"
          ? derived.occurrence_date === now.slice(0, 10)
          : derived.status !== "dormant",
      );
      const next = plainNext(day);
      return {
        now,
        weekday,
        timezone,
        objective: next && {
          id: next.id,
          title: plain(next.title),
          status: next.derived.status,
          why: reasonOf(next, day),
          because: whyNext(next, day),
        },
        chapter: day.focus && chapterView(day.focus, day),
        today: Object.groupBy(
          today.map((mission) => missionView(mission, day)),
          ({ status = "available" }) => status,
        ),
        other_missions: day.missions.length - today.length,
      };
    },
  }),

  tool({
    name: "list_missions",
    title: "All missions",
    description: `List missions of every day with their status now. Use it to find the id of a mission, or to look beyond today.

Returns up to ${PAGE} at a time, first what can be done now. "dormant" means nothing to do today: "unlocks_at" says when it comes back.`,
    input: z.strictObject({
      ...commands.list_missions.shape,
      text: z.string().max(120).optional().describe("Part of the title."),
      offset,
    }),
    hints: { reads: true },
    async run({ kind, status, text, offset }, session) {
      const day = await session.day();
      const missions = inOrder(day).filter(
        (mission) =>
          (!kind || mission.kind === kind) &&
          (!status || mission.derived.status === status) &&
          has(text, mission.title),
      );
      return pageOf(missions, offset, (mission) => missionView(mission, day));
    },
  }),

  tool({
    name: "get_mission",
    title: "One mission",
    description: `See everything about one mission: its dates and times, how it repeats, what it waits for and what waits for it. Call it before you change how a mission repeats or its single dates.

"checklist" is what to bring for it, and "chapter" what it belongs to. "next_days" are the dates of the next 7 days only. "single_dates" are all coming dates that have their own times or are cancelled, however far away. "has_notes" means that there are notes. They are private: you can't read or replace them.`,
    input: z.strictObject({ mission_id: missionId }),
    hints: { reads: true },
    async run({ mission_id }, session) {
      const day = await session.day();
      return missionDetail(missionIn(day, mission_id), day);
    },
  }),

  tool({
    name: "list_chapters",
    title: "The chapters",
    description: `List the chapters of the person's life: a trip, a move, a month of exams. A chapter holds missions together, and has a checklist of its own. Several can run at the same time, and "in_focus" is the one that they are in the middle of.

"must_be_done" says how many of its missions are done or skipped, apart from those that are optional. Use get_chapter for its missions.`,
    input: z.strictObject({
      status: z.enum(CHAPTER_STATUSES).optional(),
      offset,
    }),
    hints: { reads: true },
    async run({ status, offset }, session) {
      const day = await session.day();
      const chapters = day.chapters
        .filter(({ derived }) => !status || derived.status === status)
        .toSorted(
          (a, b) =>
            Number(b.derived.in_focus) - Number(a.derived.in_focus) ||
            b.starts_on.localeCompare(a.starts_on),
        );
      return pageOf(chapters, offset, (chapter) => chapterView(chapter, day));
    },
  }),

  tool({
    name: "get_chapter",
    title: "One chapter",
    description: `See a chapter with all its missions in the order of their days, and its checklist with what is ticked. Call it before you change a plan, so that you change what is there and don't add it twice.`,
    input: z.strictObject({ chapter_id: chapterId }),
    hints: { reads: true },
    async run({ chapter_id }, session) {
      const day = await session.day();
      return chapterDetail(chapterIn(day, chapter_id), day);
    },
  }),

  tool({
    name: "list_places",
    title: "The place book",
    description: `List the places that the person saved, with the names they use for them, opening hours and whether each is open now. A mission needs the id of one of these.

Not there? Use search_places, then save_place.`,
    input: z.strictObject({
      text: z
        .string()
        .max(120)
        .optional()
        .describe("Part of the name, or of another name for it."),
      offset,
    }),
    hints: { reads: true },
    async run({ text, offset }, session) {
      const day = await session.day();
      const places = day.places
        .filter(({ name, aliases }) => has(text, name, ...aliases))
        .toSorted((a, b) => a.name.localeCompare(b.name));
      return pageOf(places, offset, (place) => placeView(place, day));
    },
  }),

  tool({
    name: "search_places",
    title: "Search the map",
    description: `Search public map data for a place that list_places doesn't have. Look there first.

Returns up to 8 results with name, address, category and a result_id for save_place. When more than one could be meant, ask the person which. When nothing fits, say so: the person can drop a pin in the app. Never make up a place.`,
    input: commands.find_place,
    hints: { reads: true, outside: true },
    async run({ query }, session) {
      const found = await findPlaces(session, query);
      return {
        results: found.map(({ name, address, category, osm_id }) => ({
          result_id: resultId(query, osm_id),
          name: plain(name),
          address: plain(address),
          category,
        })),
      };
    },
  }),

  tool({
    name: "get_history",
    title: "What happened",
    description: `See what was added, changed, started, finished, skipped, deleted or undone, newest first, and by whom. Use it when the person asks what happened, or to find the event_id or batch_id for undo.

"by" is "agent" for you and other agents, "text", "voice" or "suggestion" for Blip's own AI, and else the person.`,
    input: z.strictObject({
      mission_id: missionId.optional(),
      days: z
        .int()
        .min(1)
        .max(365)
        .default(7)
        .describe("How many days to look back."),
      offset,
    }),
    hints: { reads: true },
    async run({ mission_id, days, offset }, session) {
      const since = new Date(session.now.getTime() - days * 86_400_000);
      const [day, all] = await Promise.all([
        session.day(),
        session.api.all(eventApi.list, {
          mission: mission_id,
          since: since.toISOString(),
        }),
      ]);
      // When the person arrived where stays between them and the app.
      const events = all.filter(({ verb }) => verb !== "arrived");
      return pageOf(events, offset, (event) =>
        eventView(event, { ...day, events: all }),
      );
    },
  }),
];

/* Changing -------------------------------------------------------------- */

/** Holds what `save_place` needs to find the position again. It is never shown one. */
const resultId = (query: string, osmId: string) =>
  Buffer.from(JSON.stringify([query, osmId])).toString("base64url");

function searchOf(id: string) {
  try {
    const parts: unknown = JSON.parse(Buffer.from(id, "base64url").toString());
    return z.tuple([z.string(), z.string()]).parse(parts);
  } catch {
    throw new Refusal("result_id: Use one that search_places gave you.");
  }
}

/** Whether a list would say the same as it does now. */
const sameList = (
  texts: readonly string[] | undefined,
  items: readonly { text: string }[],
) =>
  texts === undefined ||
  isDeepStrictEqual(
    texts,
    items.map(({ text }) => text),
  );

/** The fields that would really change. */
function differs(mission: object, fields: Record<string, unknown>) {
  return Object.entries(fields).some(
    ([name, value]) =>
      value !== undefined &&
      !isDeepStrictEqual(mission[name as keyof typeof mission], value),
  );
}

const DELETED = `That is deleted. ${REPEATED}`;

const { place_id: _place, ...placeShape } = commands.save_place.shape;
const {
  ref: _ref,
  use_current_location: _here,
  search_result_id: _result,
  name: placeName,
  ...placeFields
} = placeShape;

/** `chapter_id` is not in it: in add_chapter, all of them belong to that one. */
const { chapter_id: _chapter, ...missionShape } = commands.create_mission.shape;
const { ref: _chapterRef, ...chapterShape } = commands.create_chapter.shape;
const newMission = z
  .strictObject({ ...missionShape, place_id: missionPlace })
  .check((ctx) => {
    // The rules between the fields, such as a due date before the start.
    const { place_id: _place, after: _after, ...rest } = ctx.value;
    const checked = commands.create_mission.safeParse(rest);
    for (const issue of checked.error?.issues ?? [])
      ctx.issues.push({ ...issue, input: ctx.value } as (typeof ctx.issues)[0]);
  });

/** A ref for the new chapter that none of its missions uses. */
function freeRef(missions: readonly { ref?: string; after?: string[] }[]) {
  const used = new Set(
    missions.flatMap(({ ref, after = [] }) => [ref, ...after]),
  );
  return Array.from({ length: 99 }, (_, n) => `new-${n + 1}`).find(
    (ref) => !used.has(ref),
  );
}

const ADDED = (count: number) =>
  count === 1 ? " with 1 mission" : count ? ` with ${count} missions` : "";

const writing = [
  tool({
    name: "add_missions",
    title: "Add missions",
    description: `Put new missions on the map, several at once. Everything the person has to do or wants to do is a mission.

Send all of them in one call, so that one undo takes them back. For one that waits for another, give the first a "ref" such as "new-1" and put that in "after" of the later one. Times that differ from day to day are "recurrence": {"type": "roster"} with "days".

Leave out what the person did not say, and ask when the kind, the day or the place is unclear. Never invent a time or a place. A place needs its id first: list_places, or search_places and save_place.

It is all or nothing. Returns the new missions with their status, and a batch_id for undo.`,
    input: z.strictObject({
      missions: z
        .array(
          commands.create_mission.safeExtend({
            place_id: missionPlace,
            chapter_id: missionChapter,
          }),
        )
        .min(1)
        .max(50)
        .describe("In order: a mission comes after the ones it waits for."),
    }),
    hints: {},
    async run(args, session) {
      const day = await session.day();
      return change(
        session,
        day,
        { tool: "add_missions", args },
        args.missions.map((mission) => ({
          name: "create_mission",
          args: mission,
        })),
        () =>
          args.missions.length === 1
            ? `Added ${quoted(args.missions[0]!.title)}.`
            : `Added ${args.missions.length} missions.`,
      );
    },
  }),

  tool({
    name: "update_mission",
    title: "Change a mission",
    description: `Change one mission for good: its title, kind, place, dates, times, how it repeats, what it waits for, its chapter or its checklist. Send only what changes; null clears a field. "recurrence", "after" and "checklist" replace the old ones, so read them with get_mission first. A recurrence of "once" removes the times of single dates. Notes can be set only where there are none.

For one day or one week that is different, use set_days. When it is done or left out, use complete_mission or skip_mission. Returns the mission as it is now, and a batch_id for undo.`,
    input: commands.update_mission.safeExtend({
      mission_id: missionId,
      place_id: missionPlace,
      chapter_id: missionChapter,
      after: z
        .array(z.uuid())
        .max(10)
        .optional()
        .describe(
          "The ids of the missions that must be done or skipped before this one unlocks. This replaces the old list.",
        ),
    }),
    hints: {},
    async run(args, session) {
      const day = await session.day();
      const mission = missionIn(day, args.mission_id);
      const {
        mission_id: _id,
        place_id: place,
        chapter_id: chapter,
        checklist,
        ...fields
      } = args;
      if (
        !differs(mission, { ...fields, place, chapter }) &&
        sameList(checklist, mission.checklist)
      )
        return unchanged(
          `${quoted(mission.title)} is like that already, so nothing was changed.`,
        );
      return change(
        session,
        day,
        { tool: "update_mission", args },
        [{ name: "update_mission", args }],
        () => `Changed ${quoted(mission.title)}.`,
      );
    },
  }),

  tool({
    name: "set_days",
    title: "Set single dates",
    description: `Set, move or cancel single dates of a repeating mission, such as this week's roster or one day off. Send the whole week in one call. Dates that you don't list stay as they are.

A day off is {"date": "...", "cancelled": true}. An end that is not later than the start is on the next day. Not possible for a mission that happens once: use update_mission. Returns the mission with its "single_dates", where you can see them, and a batch_id for undo.`,
    input: commands.set_days.safeExtend({ mission_id: missionId }),
    hints: {},
    async run(args, session) {
      const day = await session.day();
      const mission = missionIn(day, args.mission_id);
      const same = args.days.every((sent) =>
        mission.overrides.some((old) => isDeepStrictEqual(old, sent)),
      );
      if (same)
        return unchanged(
          `${quoted(mission.title)} has these days already, so nothing was changed.`,
        );
      const { length } = args.days;
      return change(
        session,
        day,
        { tool: "set_days", args },
        [{ name: "set_days", args }],
        () =>
          `Set ${length} ${length === 1 ? "day" : "days"} of ${quoted(mission.title)}.`,
      );
    },
  }),

  recording({
    name: "start_mission",
    title: "Start a mission",
    command: "start_navigation",
    status: "active",
    verb: "Started",
    description: `Say that the person starts a mission now. Use it when they say they are on it or on their way. The app then shows it as the objective, and has the directions.

Returns the mission as it is now, and a batch_id for undo.`,
  }),
  recording({
    name: "complete_mission",
    title: "Finish a mission",
    command: "complete",
    status: "done",
    verb: "Finished",
    description: `Mark a mission as done. Use it when the person says that it is done, and never because its time is over.

Leave out "occurrence_date" for the turn of now. It is the date that the turn belongs to, and not the day on which the person did it: something from Monday that is done on Wednesday still counts for Monday.

"also_changed" lists the missions that this unlocked: tell the person. A repeating mission comes back on its next date. Returns the mission as it is now, and a batch_id for undo.`,
  }),
  recording({
    name: "skip_mission",
    title: "Skip a mission",
    command: "skip",
    status: "skipped",
    verb: "Skipped",
    description: `Leave out a mission this time. It counts as settled, so missions that wait for it unlock: "also_changed" lists them. A repeating mission comes back on its next date. To stop it for good, use delete_mission. Leave out "occurrence_date" for the turn of now, or give the date of another one.

Returns the mission as it is now, and a batch_id for undo.`,
  }),

  tool({
    name: "delete_mission",
    title: "Delete a mission",
    description: `Remove a mission for good, with all its dates. Rarely right: complete_mission, skip_mission and set_days keep it.

Ask the person first, by title. Send confirm: true only after a clear yes. Without it, nothing is deleted. Returns a batch_id for undo.`,
    input: z.strictObject({ mission_id: missionId, confirm }),
    hints: { deletes: true },
    async run({ mission_id, confirm }, session) {
      const day = await session.day();
      const call = { tool: "delete_mission", args: { mission_id } };
      const before = doneBefore(session, day, call, DELETED);
      if (before) return before;
      const mission = missionIn(day, mission_id);
      const title = quoted(mission.title);
      if (!confirm)
        throw new Refusal(
          `Nothing was deleted. Ask the person whether to delete ${title}, and after a clear yes send confirm: true.`,
        );
      return change(
        session,
        day,
        call,
        [{ name: "delete_mission", args: { mission_id } }],
        () => `Deleted ${title}.`,
        { mayDelete: true },
      );
    },
  }),

  tool({
    name: "add_chapter",
    title: "Add a chapter",
    description: `Begin a chapter with all its missions in one call: a trip with its itinerary, a move, a month of exams. Not for one errand, or for things that only happen on the same day.

"checklist" is what to bring or look after for the whole of it, and each mission can have a list of its own. Things to bring are items, and never missions. All missions must be done for the chapter to be complete, except those with "optional": true, such as "if there is time". For one that waits for another, use "ref" and "after" as in add_missions. A place needs its id first: list_places, or search_places and save_place. For a city that they travel to, call unlock_area too, so that its map is there.

Send only what the person said or agreed to, and ask when a day is unclear. It is all or nothing. Returns the chapter with its missions, and a batch_id for undo, which takes back all of it.`,
    input: z
      .strictObject({
        ...chapterShape,
        missions: z
          .array(newMission)
          .max(50)
          .default([])
          .describe(
            "In order: a mission comes after the ones it waits for. Without a day, one is for the first day of the chapter.",
          ),
      })
      .check(({ value, issues }) => {
        if (value.starts_on && value.ends_on && value.ends_on < value.starts_on)
          issues.push({
            code: "custom",
            path: ["ends_on"],
            message: "chapter:validation.ends_on_early",
            input: value,
          });
      }),
    hints: {},
    async run(args, session) {
      const day = await session.day();
      const { missions, ...chapter } = args;
      const ref = freeRef(missions);
      return change(
        session,
        day,
        { tool: "add_chapter", args },
        [
          { name: "create_chapter", args: { ...chapter, ref } },
          ...missions.map((mission) => ({
            name: "create_mission",
            args: { ...mission, chapter_id: ref },
          })),
        ],
        () => `Added ${quoted(chapter.title)}${ADDED(missions.length)}.`,
      );
    },
  }),

  tool({
    name: "update_chapter",
    title: "Change a chapter",
    description: `Change a chapter itself: its title, its first or last day, its checklist, or put it in focus. Send only what changes. "checklist" replaces the list, so read it with get_chapter first and send every item that stays exactly as it is: it keeps its tick.

Its missions keep their days. To move all of it, use move_chapter. For its missions use add_missions with chapter_id, update_mission, or delete_mission. "ended": true ends it now, when a trip is called off or they are done with it. Returns the chapter as it is now, and a batch_id for undo.`,
    input: commands.update_chapter.safeExtend({ chapter_id: chapterId }),
    hints: {},
    async run(args, session) {
      const day = await session.day();
      const chapter = chapterIn(day, args.chapter_id);
      const { chapter_id: _id, checklist, focus, ended, ...fields } = args;
      const isEnded = chapter.ended_at !== null;
      if (
        !differs(chapter, fields) &&
        sameList(checklist, chapter.checklist) &&
        (!focus || chapter.derived.in_focus) &&
        (ended ?? isEnded) === isEnded
      )
        return unchanged(
          `${quoted(chapter.title)} is like that already, so nothing was changed.`,
        );
      return change(
        session,
        day,
        { tool: "update_chapter", args },
        [{ name: "update_chapter", args }],
        () => `Changed ${quoted(chapter.title)}.`,
      );
    },
  }),

  tool({
    name: "move_chapter",
    title: "Move a chapter",
    description: `Move a whole chapter to another first day. Its last day and all its missions that are not finished move by as many days. Use it when a trip is a day later, and never move the missions one by one. Weekdays of repeating missions stay.

Returns the chapter with its missions, and a batch_id for undo.`,
    // A day and not a number of days: the same call twice must not move it twice, and
    // "one more day" must not look like the same call.
    input: z.strictObject({
      chapter_id: chapterId,
      starts_on: commands.create_chapter.shape.starts_on
        .unwrap()
        .describe("Its new first day, YYYY-MM-DD."),
    }),
    hints: {},
    async run(args, session) {
      const day = await session.day();
      const { id, title, starts_on } = chapterIn(day, args.chapter_id);
      const call = { tool: "move_chapter", args };
      const moved = `Moved ${quoted(title)}. It begins on ${args.starts_on}.`;
      const before = doneBefore(session, day, call, `${moved} ${REPEATED}`);
      if (before) return before;
      const days = daysBetween(starts_on, args.starts_on);
      if (days === 0)
        return unchanged(
          `${quoted(title)} begins on ${starts_on} already. Nothing was changed.`,
        );
      return change(
        session,
        day,
        call,
        [{ name: "move_chapter", args: { chapter_id: id, days } }],
        () => moved,
      );
    },
  }),

  tool({
    name: "delete_chapter",
    title: "Delete a chapter",
    description: `Remove a chapter. Its missions stay without one, unless with_missions is true. Rarely right: a chapter that is over stays as a memory, and one that is called off is ended with update_chapter.

Ask the person first, by title, and say whether its missions go too. Send confirm: true only after a clear yes. Without it, nothing is deleted. Returns a batch_id for undo.`,
    input: z.strictObject({
      chapter_id: chapterId,
      with_missions: commands.delete_chapter.shape.with_missions,
      confirm,
    }),
    hints: { deletes: true },
    async run({ chapter_id, with_missions, confirm }, session) {
      const day = await session.day();
      const args = { chapter_id, with_missions };
      const call = { tool: "delete_chapter", args };
      const before = doneBefore(session, day, call, DELETED);
      if (before) return before;
      const title = quoted(chapterIn(day, chapter_id).title);
      const { length } = day.missions.filter(
        ({ chapter }) => chapter === chapter_id,
      );
      const fate = with_missions ? "deleted too" : "kept";
      const missions = length ? ` (its missions, ${fate}: ${length})` : "";
      if (!confirm)
        throw new Refusal(
          `Nothing was deleted. Ask the person whether to delete ${title}${missions}, and after a clear yes send confirm: true.`,
        );
      return change(
        session,
        day,
        call,
        [{ name: "delete_chapter", args }],
        () => `Deleted ${title}${missions}.`,
        { mayDelete: true },
      );
    },
  }),

  tool({
    name: "tick_items",
    title: "Tick a checklist",
    description: `Tick items on the checklist of a mission or a chapter, or take the ticks off with "ticked": false. Use it when the person says that something is packed or done, and never because it is likely. "items" are the texts as they are on the list, from get_mission or get_chapter.

On a repeating mission a tick counts for one turn, and the list is empty again for the next. To change the list itself, use update_mission or update_chapter. Returns what has the list, and a batch_id for undo.`,
    input: commands.tick_items.safeExtend({
      mission_id: missionId.optional(),
      chapter_id: chapterId.optional(),
    }),
    hints: {},
    async run(args, session) {
      const day = await session.day();
      const { mission_id, chapter_id, items, ticked } = args;
      if ((mission_id === undefined) === (chapter_id === undefined))
        throw new Refusal(
          "Give one of mission_id or chapter_id, and not both.",
        );
      const today = day.local_now.slice(0, 10);
      let title: string;
      let list: ShownItem[];
      if (chapter_id) {
        const chapter = chapterIn(day, chapter_id);
        title = quoted(chapter.title);
        list = shownItems(chapter, null, today);
      } else {
        const mission = missionIn(day, mission_id!);
        title = quoted(mission.title);
        list = shownItems(mission, mission.derived, today);
      }
      const named = items.map((text) => {
        const item = list.find((one) => sameItem(one.text) === sameItem(text));
        if (!item)
          throw new Refusal(
            `${quoted(text)} is not on the list of ${title}. It has: ${list.map((one) => quoted(one.text)).join(", ") || "nothing"}.`,
          );
        return item;
      });
      if (named.every((item) => item.ticked === ticked))
        return unchanged(
          `${ticked ? "That is ticked" : "Nothing of that is ticked"} on the list of ${title} already, so nothing was changed.`,
        );
      const left = list.filter(
        (item) => !(named.includes(item) ? ticked : item.ticked),
      ).length;
      return change(
        session,
        day,
        { tool: "tick_items", args },
        [{ name: "tick_items", args }],
        () =>
          `${ticked ? "Ticked" : "Took the tick off"} ${named.map((item) => quoted(item.text)).join(", ")} for ${title}. Not ticked yet: ${left}.`,
      );
    },
  }),

  tool({
    name: "save_place",
    title: "Save a place",
    description: `Save a place in the person's place book, or change a saved one. Give exactly one of result_id (a result of search_places, for a new place) or place_id (to change that place).

"name" is what the person calls it. Send only the other fields that they told you about, such as opening hours. Notes can be set only where there are none. Look in list_places first, so that no place is there twice. Returns the place with its id, for add_missions, and a batch_id for undo.`,
    input: z.strictObject({
      name: placeName,
      result_id: z
        .string()
        .min(1)
        .max(1000)
        .optional()
        .describe("From search_places. Blip finds the position by it."),
      place_id: placeId.optional(),
      ...placeFields,
    }),
    hints: {},
    async run({ result_id, ...fields }, session) {
      const day = await session.day();
      if ((result_id === undefined) === (fields.place_id === undefined))
        throw new Refusal("Give one of result_id or place_id, and not both.");
      if (fields.place_id) placeIn(day, fields.place_id);
      const call = { tool: "save_place", args: { result_id, ...fields } };
      const done = `Saved ${quoted(fields.name)}.`;
      let search_result_id: string | undefined;
      if (result_id) {
        const [query, osmId] = searchOf(result_id);
        // A search may find something else now. That must not hide that it worked.
        const before = doneBefore(session, day, call, `${done} ${REPEATED}`);
        if (before) return before;
        const found = await findPlaces(session, query);
        if (!found.some(({ osm_id }) => osm_id === osmId))
          throw new Refusal(
            "The map doesn't have this result any more. Call search_places again.",
          );
        search_result_id = osmId;
      }
      return change(
        session,
        day,
        call,
        [{ name: "save_place", args: { ...fields, search_result_id } }],
        () => done,
      );
    },
  }),

  tool({
    name: "delete_place",
    title: "Delete a place",
    description: `Remove a place from the place book. Missions there stay, without a place.

Ask the person first, by name. Send confirm: true only after a clear yes. Without it, nothing is deleted. Returns a batch_id for undo.`,
    input: z.strictObject({ place_id: placeId, confirm }),
    hints: { deletes: true },
    async run({ place_id, confirm }, session) {
      const day = await session.day();
      const call = { tool: "delete_place", args: { place_id } };
      const before = doneBefore(session, day, call, DELETED);
      if (before) return before;
      const name = quoted(placeIn(day, place_id).name);
      const used = day.missions.filter(
        ({ place }) => place === place_id,
      ).length;
      if (!confirm)
        throw new Refusal(
          `Nothing was deleted. Ask the person whether to delete ${name}${used ? ` (missions there: ${used})` : ""}, and after a clear yes send confirm: true.`,
        );
      return change(
        session,
        day,
        call,
        [{ name: "delete_place", args: { place_id } }],
        () =>
          `Deleted ${name}.${used ? ` Missions that have no place now: ${used}.` : ""}`,
        { mayDelete: true },
      );
    },
  }),

  tool({
    name: "unlock_area",
    title: "Get the map of a city",
    description: `Ask for the map of a city, so that it is in the app when the person gets there: about 30 km around its middle with every street, also without a connection. Use it when they plan a trip, or ask for a map. A mission at a saved place needs no call: the app gets the map around it by itself.

When two cities have that name, ask the person which one, and always send the country too: "Cordoba, Argentina". Returns what the public map found, so say it when that is not what they meant. The map takes a minute or two. It can't be undone from here: the person can remove it in Blip under Settings, Map areas.`,
    input: z.strictObject({
      name: z
        .string()
        .trim()
        .min(2)
        .max(120)
        .describe("A city or a public place, with its country."),
    }),
    hints: { outside: true },
    run: ({ name }, session) => unlockArea(session, name),
  }),

  tool({
    name: "undo",
    title: "Undo",
    description: `Take back a change. Give the batch_id that a change returned, or an event_id from get_history. Without either, it takes back the newest change that an agent made. An undo can't be undone.

When it would also take away something that the person or Blip's own AI did, it does nothing and says what that is. Ask the person, and send confirm: true only after a clear yes. Taking back "created" removes the mission or place for good, and delete_mission does not: that one can be undone.

Say what was undone. A second undo without an id does not go further back: it tells you the change before, and its id. "newer" is a later change that somebody else made: when the person meant that one, use its id.`,
    input: z.strictObject({
      batch_id: z
        .uuid()
        .optional()
        .describe("Takes back everything that was done in that one call."),
      event_id: z.uuid().optional().describe("Takes back this one change."),
      confirm: z
        .boolean()
        .default(false)
        .describe(
          "True only after the person said yes to losing exactly what this tool named.",
        ),
    }),
    hints: { deletes: true },
    async run({ batch_id, event_id, confirm }, session) {
      if (batch_id && event_id)
        throw new Refusal("Give batch_id or event_id, and not both.");
      const day = await session.day();
      const undone = new Set(day.events.map(({ reverts }) => reverts));
      const changes = day.events.filter(
        ({ id, verb }) =>
          verb !== "undone" && verb !== "arrived" && !undone.has(id),
      );
      const last = changes.find(({ source }) => source === "agent");
      if (!event_id && !batch_id) {
        // Agents' changes, and what was undone by anybody.
        const [newest] = day.events.filter(
          ({ source, verb }) => source === "agent" || verb === "undone",
        );
        const [newer] = changes;
        if (!last)
          return unchanged(
            newer
              ? `No agent changed anything that can be undone. The last change is ${eventText(newer, day)}: if the person means that one, call undo with event_id ${newer.id}.`
              : "There is nothing to undo.",
          );
        if (newest?.verb === "undone")
          return unchanged(
            `The last change is undone already. The one before is ${eventText(last, day)}: to take that back too, call undo with event_id ${last.id}.`,
          );
      }
      const batch = batch_id ?? (event_id ? null : last?.batch_id);
      const undoing = changes.filter((event) =>
        batch ? event.batch_id === batch : event.id === (event_id ?? last?.id),
      );
      const [event] = undoing;
      if (!event) {
        if (
          day.events.some(
            ({ id, ...other }) =>
              id === event_id || (batch && other.batch_id === batch),
          )
        )
          return unchanged("This was undone already, so nothing was changed.");
        throw new Refusal(
          `There is no change with this ${batch_id ? "batch_id" : "event_id"} in the last 40 days. Find it with get_history.`,
        );
      }

      const lost = notByAgents(undoing, day);
      if (lost.length > 0 && !confirm)
        throw new Refusal(
          `Nothing was undone. This would take away what no agent did: ${lost.slice(0, 5).join(", ")}${lost.length > 5 ? ` and ${lost.length - 5} more` : ""}. An undo can't be undone. Ask the person, and after a clear yes send ${batch ? `batch_id ${batch}` : `event_id ${event.id}`} with confirm: true.`,
        );
      const change = await undoChange(
        session,
        day,
        event,
        batch ? "batch" : "event",
      );
      // Only when nobody said which one: the person may have meant their own.
      const [newer] = changes;
      if (event_id || batch_id || !newer || newer.source === "agent")
        return change;
      return {
        ...change,
        newer: {
          event_id: newer.id,
          is: eventText(newer, day),
          next: "Somebody else did this later, and it is still there. If the person meant this one, ask, then call undo with its event_id.",
        },
      };
    },
  }),

  tool({
    name: "ask_blip",
    title: "Ask Blip's AI",
    description: `Pass on what the person said, in any language, to Blip's own AI. It knows the day and turns the words into changes. Use it for a long or mixed request in the person's own words. When you know what to change, the other tools are quicker and exact.

It answers with what it would do and changes nothing. Tell the person, and after a yes make exactly these changes with the other tools. With run: true it plans again, which can come out differently, and does it at once: use that only when the person needs no look at the plan first. When it asks something, ask the person, then send their answer as "text" with "earlier". It never deletes. It costs the person a little money each time.`,
    input: z.strictObject({
      text: z.string().trim().min(1).max(2000).describe("The person's words."),
      earlier: z
        .array(
          z.strictObject({
            text: z.string().min(1).max(2000),
            question: z.string().min(1).max(300),
          }),
        )
        .max(3)
        .default([])
        .describe("What was said and asked before this answer, oldest first."),
      run: z
        .boolean()
        .default(false)
        .describe("True to make the changes, and not only plan them."),
    }),
    hints: { outside: true },
    run: askBlip,
  }),
];

/** Starting, finishing and skipping differ only in their words. */
function recording(spec: {
  name: string;
  title: string;
  description: string;
  command: "start_navigation" | "complete" | "skip";
  status: "active" | "done" | "skipped";
  verb: string;
}): Tool {
  return tool({
    ...spec,
    input: z.strictObject({
      mission_id: missionId,
      ...(spec.command !== "start_navigation" && {
        occurrence_date: commands.complete.shape.occurrence_date,
      }),
    }),
    hints: {},
    async run(args, session) {
      const day = await session.day();
      const mission = missionIn(day, args.mission_id);
      const title = quoted(mission.title);
      const { status, occurrence_date } = mission.derived;
      const sent = args.occurrence_date as string | undefined;
      const date = sent ?? occurrence_date;
      if (status === spec.status && date === occurrence_date)
        return unchanged(
          `${title} is ${status} already, so nothing was changed.`,
        );
      const call = { tool: spec.name, args };
      // The same words can mean a new turn when a day has ended since.
      const counted = eventsBefore(session, day, call)?.[0]?.occurrence_date;
      if (!sent && counted && counted !== occurrence_date)
        return unchanged(
          `${title} was ${spec.verb.toLowerCase()} for ${counted} a moment ago, so nothing was changed.${occurrence_date ? ` If the person means its turn of ${occurrence_date} too, send that as occurrence_date.` : ""}`,
        );
      const other = sent && sent !== occurrence_date ? ` for ${sent}` : "";
      return change(
        session,
        day,
        call,
        [{ name: spec.command, args }],
        () => `${spec.verb} ${title}${other}.`,
      );
    },
  });
}

export const TOOLS: readonly Tool[] = [...reading, ...writing];
