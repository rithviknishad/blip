/**
 * The tools. Their descriptions are written for agents: when to call one, what comes
 * back, and what to do next. The rules for missions and places come from the schemas of
 * the app's commands.
 */
import { askBlip } from "./ask.ts";
import {
  change,
  eventText,
  findPlaces,
  unchanged,
  undoChange,
} from "./changes.ts";
import {
  eventView,
  missionDetail,
  missionView,
  placeView,
  reasonOf,
  whyNext,
} from "./views.ts";
import { plain, quoted, Refusal } from "./words.ts";
import type { Day, Session } from "./world.ts";
import { plainNext } from "@/ai/plainNext";
import { buildSnapshot } from "@/ai/snapshot";
import { aiCommandSchemas } from "@/commands/schemas";
import { groupMissions } from "@/components/MissionList/groups";
import eventApi from "@/types/event/eventApi";
import type { MissionRead } from "@/types/mission/mission";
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

Returns the time on the person's clock, the objective (the one mission to do next, and "because" says why that one), and today's missions by status: active, overdue, available, upcoming, locked, missed, done, skipped. Each has its id, times, place, and "why" it has that status. Blip works these out itself, so repeat them and never work out a status or a time yourself.

Missions of other days are not here: see list_missions.`,
    input: z.strictObject({}),
    hints: { reads: true },
    async run(_args, session) {
      const day = await session.day();
      const { now, weekday, timezone, missions } = buildSnapshot(day);
      const ids = new Set(
        missions.flatMap(({ id, status }) =>
          status === "dormant" ? [] : [id],
        ),
      );
      // In the order of the app: what can be done now comes first.
      const today = inOrder(day).filter(({ id }) => ids.has(id));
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
    description: `See everything about one mission: its dates and times, how it repeats, its next days, what it waits for and what waits for it. Call it before you change how a mission repeats or its single dates.

"has_notes" means that the person wrote notes. They are private: you can't read them, and setting "notes" replaces them.`,
    input: z.strictObject({ mission_id: missionId }),
    hints: { reads: true },
    async run({ mission_id }, session) {
      const day = await session.day();
      return missionDetail(missionIn(day, mission_id), day);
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
      const day = await session.day();
      const found = await findPlaces(session, day, query);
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

"by" is "agent" for you and other agents, "text" or "voice" for Blip's own AI, and else the person.`,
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

/** The fields of a mission that would really change. */
function differs(mission: MissionRead, fields: Record<string, unknown>) {
  return Object.entries(fields).some(
    ([name, value]) =>
      value !== undefined &&
      !isDeepStrictEqual(mission[name as keyof MissionRead], value),
  );
}

const { place_id: _place, ...placeShape } = commands.save_place.shape;
const {
  ref: _ref,
  use_current_location: _here,
  search_result_id: _result,
  name: placeName,
  ...placeFields
} = placeShape;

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
        .array(commands.create_mission.safeExtend({ place_id: missionPlace }))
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
    description: `Change one mission for good: its title, kind, place, dates, times, how it repeats or what it waits for. Send only what changes; null clears a field. "recurrence" and "after" replace the old ones, so read them with get_mission first.

For one day or one week that is different, use set_days. When it is done or left out, use complete_mission or skip_mission. Returns the mission as it is now, and a batch_id for undo.`,
    input: commands.update_mission.safeExtend({
      mission_id: missionId,
      place_id: missionPlace,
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
      const { mission_id: _id, place_id: place, ...fields } = args;
      if (!differs(mission, { ...fields, place }))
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

A day off is {"date": "...", "cancelled": true}. An end that is not later than the start is on the next day. Not possible for a mission that happens once: use update_mission. Returns the mission with its next days, and a batch_id for undo.`,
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

"also_changed" lists the missions that this unlocked: tell the person. A repeating mission comes back on its next date. Returns the mission as it is now, and a batch_id for undo.`,
  }),
  recording({
    name: "skip_mission",
    title: "Skip a mission",
    command: "skip",
    status: "skipped",
    verb: "Skipped",
    description: `Leave out a mission this time. It counts as settled, so missions that wait for it unlock: "also_changed" lists them. A repeating mission comes back on its next date. To stop it for good, use delete_mission.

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
      const mission = missionIn(day, mission_id);
      const title = quoted(mission.title);
      if (!confirm)
        throw new Refusal(
          `Nothing was deleted. Ask the person whether to delete ${title}, and after a clear yes send confirm: true.`,
        );
      return change(
        session,
        day,
        { tool: "delete_mission", args: { mission_id } },
        [{ name: "delete_mission", args: { mission_id } }],
        () => `Deleted ${title}.`,
        { mayDelete: true },
      );
    },
  }),

  tool({
    name: "save_place",
    title: "Save a place",
    description: `Save a place in the person's place book, or change a saved one. Give exactly one of result_id (a result of search_places, for a new place) or place_id (to change that place).

"name" is what the person calls it. Send only the other fields that they told you about, such as opening hours. Look in list_places first, so that no place is there twice. Returns the place with its id, for add_missions, and a batch_id for undo.`,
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
      let search_result_id: string | undefined;
      if (result_id) {
        const [query, osmId] = searchOf(result_id);
        const found = await findPlaces(session, day, query);
        if (!found.some(({ osm_id }) => osm_id === osmId))
          throw new Refusal(
            "The map doesn't have this result any more. Call search_places again.",
          );
        search_result_id = osmId;
      }
      return change(
        session,
        day,
        { tool: "save_place", args: { result_id, ...fields } },
        [{ name: "save_place", args: { ...fields, search_result_id } }],
        () => `Saved ${quoted(fields.name)}.`,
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
        { tool: "delete_place", args: { place_id } },
        [{ name: "delete_place", args: { place_id } }],
        () =>
          `Deleted ${name}.${used ? ` Missions that have no place now: ${used}.` : ""}`,
        { mayDelete: true },
      );
    },
  }),

  tool({
    name: "undo",
    title: "Undo",
    description: `Take back a change. Give the batch_id that a change returned, or an event_id from get_history. Without either, it takes back the last change, whoever made it.

Say what was undone. A second undo without an id does not go further back: it tells you the change before, and its id.`,
    input: z.strictObject({
      batch_id: z
        .uuid()
        .optional()
        .describe("Takes back everything that was done in that one call."),
      event_id: z.uuid().optional().describe("Takes back this one change."),
    }),
    hints: {},
    async run({ batch_id, event_id }, session) {
      if (batch_id && event_id)
        throw new Refusal("Give batch_id or event_id, and not both.");
      const day = await session.day();
      const undone = new Set(day.events.map(({ reverts }) => reverts));
      const changes = day.events.filter(
        ({ id, verb }) =>
          verb !== "undone" && verb !== "arrived" && !undone.has(id),
      );
      if (event_id || batch_id) {
        const known = day.events.filter(
          (event) => event.id === event_id || event.batch_id === batch_id,
        );
        const event = changes.find((item) => known.includes(item));
        if (event)
          return undoChange(session, day, event, batch_id ? "batch" : "event");
        if (known.length > 0)
          return unchanged("This was undone already, so nothing was changed.");
        throw new Refusal(
          `There is no change with this ${batch_id ? "batch_id" : "event_id"} in the last 40 days. Find it with get_history.`,
        );
      }
      const last = changes[0];
      if (!last) return unchanged("There is nothing to undo.");
      if (day.events.find(({ verb }) => verb !== "arrived")?.verb === "undone")
        return unchanged(
          `The last change is undone already. The one before is ${eventText(last, day)}: to take that back too, call undo with event_id ${last.id}.`,
        );
      return undoChange(session, day, last, last.batch_id ? "batch" : "event");
    },
  }),

  tool({
    name: "ask_blip",
    title: "Ask Blip's AI",
    description: `Pass on what the person said, in any language, to Blip's own AI. It knows the day and turns the words into changes. Use it for a long or mixed request in the person's own words. When you know what to change, the other tools are quicker and exact.

It answers with what it would do and changes nothing. Tell the person, or make the changes yourself with the other tools. With run: true it plans again and does it at once. When it asks something, ask the person, then send their answer as "text" with "earlier". It never deletes. It costs the person a little money each time.`,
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
      const { status, occurrence_date } = mission.derived;
      const date = args.occurrence_date ?? occurrence_date;
      if (status === spec.status && date === occurrence_date)
        return unchanged(
          `${quoted(mission.title)} is ${status} already, so nothing was changed.`,
        );
      return change(
        session,
        day,
        { tool: spec.name, args },
        [{ name: spec.command, args }],
        () => `${spec.verb} ${quoted(mission.title)}.`,
      );
    },
  });
}

export const TOOLS: readonly Tool[] = [...reading, ...writing];
