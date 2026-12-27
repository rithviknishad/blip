/**
 * One zod schema per command. This is the only definition: the forms validate
 * with it, the dispatcher checks every call with it, and
 * `docs/contracts/commands.schema.json` is generated from it
 * (`npm run contracts`), which is what the AI is given as its tools.
 *
 * - `.describe()` texts are read by the AI. Write them as tool descriptions.
 * - `error` texts are translation keys, because the forms show them.
 * - `.meta({ ai: false })` hides a command or a top-level field from the AI: it is
 *   not in the generated file, and an AI that sends it anyway is refused.
 */
import { MISSION_STATUSES } from "@/engine/types";
import type { Cell } from "@/types/area/area";
import { MISSION_KINDS } from "@/types/mission/mission";
import {
  PLACE_CATEGORIES,
  PLACE_SOURCES,
  type IsoWeekday,
} from "@/types/place/place";
import { z } from "zod";

/* Building blocks ------------------------------------------------------- */

const id = () => z.uuid({ error: "common:validation.id" });

export const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: "common:validation.time" });

export const dateSchema = z.iso.date({ error: "common:validation.date" });

export const weekdaySchema = z
  .int()
  .min(1)
  .max(7)
  .transform((day) => day as IsoWeekday)
  .describe("ISO weekday: 1 is Monday, 7 is Sunday.");

const weekdays = z
  .array(weekdaySchema)
  .min(1, { error: "common:validation.days" })
  .max(7)
  .refine((days) => new Set(days).size === days.length, {
    error: "common:validation.days_repeated",
  });

const every = (unit: string) =>
  z
    .int()
    .min(1, { error: "common:validation.every" })
    .max(52, { error: "common:validation.every" })
    .default(1)
    .describe(`Every how many ${unit}. 1 means each one.`);

/* Place fields ---------------------------------------------------------- */

export const openingRuleSchema = z.strictObject({
  days: weekdays.describe("The weekdays on which the place opens."),
  open: timeSchema.describe("Opening time, HH:MM, 24-hour, local."),
  close: timeSchema.describe(
    "Closing time, HH:MM. If it is not later than `open`, the place closes on the next day. 00:00 to 00:00 is open all day.",
  ),
});

export const placeFields = {
  name: z
    .string()
    .trim()
    .min(1, { error: "place:validation.name_required" })
    .max(120, { error: "place:validation.name_long" })
    .describe("What the user calls this place."),
  aliases: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(120, { error: "place:validation.name_long" }),
    )
    .max(10, { error: "place:validation.aliases_many" })
    .describe("Other names the user says for it, at most 10."),
  category: z
    .enum(PLACE_CATEGORIES)
    .describe("The closest category. Use `other` when none fits."),
  opening_rules: z
    .array(openingRuleSchema)
    .describe(
      "All opening hours of the place. This replaces the old ones. An empty list means always open.",
    ),
  arrival_radius_m: z
    .int()
    .min(20, { error: "place:validation.radius" })
    .max(1000, { error: "place:validation.radius" })
    .describe("How close, in metres, counts as having arrived. Default 100."),
  notes: z.string().describe("Free text for the user. Empty clears it."),
};

export const positionSchema = z.strictObject({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  source: z.enum(PLACE_SOURCES),
});
export type Position = z.output<typeof positionSchema>;

/* Mission fields -------------------------------------------------------- */

export const recurrenceSchema = z
  .discriminatedUnion("type", [
    z.strictObject({ type: z.literal("once") }).describe("It happens once."),
    z
      .strictObject({ type: z.literal("daily"), every: every("days") })
      .describe("Every so many days, counted from `starts_on`."),
    z
      .strictObject({
        type: z.literal("weekly"),
        every: every("weeks"),
        days: weekdays,
      })
      .describe("On fixed weekdays."),
    z
      .strictObject({
        type: z.literal("monthly"),
        every: every("months"),
        day_of_month: z
          .int()
          .min(1, { error: "common:validation.day_of_month" })
          .max(31, { error: "common:validation.day_of_month" })
          .describe("1 to 31. A shorter month uses its last day."),
      })
      .describe("On one day of the month."),
    z
      .strictObject({ type: z.literal("roster") })
      .describe(
        "No pattern: it happens only on the dates given with `days` or `set_days`. Use it when the time is different from day to day.",
      ),
  ])
  .describe("How it repeats.");

export const missionDaySchema = z.strictObject({
  date: dateSchema.describe("YYYY-MM-DD."),
  window_start: timeSchema
    .nullable()
    .default(null)
    .describe("Start time on this date, HH:MM. Null means from midnight."),
  window_end: timeSchema
    .nullable()
    .default(null)
    .describe(
      "End time on this date, HH:MM. Null means no end. If it is not later than the start, it ends on the next day.",
    ),
  cancelled: z
    .boolean()
    .default(false)
    .describe("True when it does not happen on this date (a day off)."),
});

const missionDays = z
  .array(missionDaySchema)
  .min(1, { error: "mission:validation.days_required" })
  .max(62, { error: "mission:validation.days_many" })
  .refine((days) => new Set(days.map((d) => d.date)).size === days.length, {
    error: "mission:validation.days_repeated",
  });

export const missionFields = {
  title: z
    .string()
    .trim()
    .min(1, { error: "mission:validation.title_required" })
    .max(120, { error: "mission:validation.title_long" })
    .describe("Short and active, such as a verb and a thing."),
  kind: z
    .enum(MISSION_KINDS)
    .describe(
      "`main`: fixed commitments that shape the day. `chore`: small tasks to get done. `exploration`: optional, for pleasure or curiosity.",
    ),
  place_id: id()
    .nullable()
    .describe(
      "ID of a saved place from the snapshot. Null for no place. Never invent one.",
    ),
  starts_on: dateSchema.describe(
    "First date, YYYY-MM-DD. For a one-time mission, the day it is meant for. Default today.",
  ),
  ends_on: dateSchema
    .nullable()
    .describe("Last date of a repeating mission. Not allowed with `once`."),
  due_on: dateSchema
    .nullable()
    .describe(
      "Last date by which a one-time mission must be done. Only with `once`, and not before `starts_on`.",
    ),
  window_start: timeSchema
    .nullable()
    .describe("Earliest local time, HH:MM, 24-hour. Null for none."),
  window_end: timeSchema
    .nullable()
    .describe(
      "Latest local time, HH:MM. If it is not later than `window_start`, it ends on the next day. Null for none.",
    ),
  recurrence: recurrenceSchema,
  after: z
    .array(id())
    .max(10, { error: "mission:validation.after_many" })
    .describe(
      "IDs of missions that must be done or skipped before this one unlocks. This replaces the old list.",
    ),
  estimate_minutes: z
    .int({ error: "mission:validation.estimate" })
    .min(1, { error: "mission:validation.estimate" })
    .max(1440, { error: "mission:validation.estimate" })
    .nullable()
    .describe("How long it takes, in minutes. Null when unknown."),
  notes: z.string().describe("Free text for the user. Empty clears it."),
  optional: z
    .boolean()
    .describe(
      "True when its chapter is complete without it. Only for a mission in a chapter.",
    ),
};

/* Checklists and chapters ------------------------------------------------ */

const itemText = z
  .string()
  .trim()
  .min(1, { error: "chapter:validation.item_required" })
  .max(120, { error: "chapter:validation.item_long" });

export const checklistSchema = z
  .array(itemText)
  .max(100, { error: "chapter:validation.items_many" })
  .refine((items) => new Set(items.map(sameItem)).size === items.length, {
    error: "chapter:validation.item_twice",
  })
  .describe(
    "Everything to bring or to look after, one short thing each. This replaces the old list. An item that keeps its text keeps its tick, so send the ones that stay exactly as they are.",
  );

/** Two items that a person would call the same. */
export function sameItem(text: string) {
  return text.trim().toLowerCase();
}

export const chapterFields = {
  title: z
    .string()
    .trim()
    .min(1, { error: "chapter:validation.title_required" })
    .max(120, { error: "chapter:validation.title_long" })
    .describe("Short, such as the name of a trip."),
  starts_on: dateSchema.describe("The first day, YYYY-MM-DD. Default today."),
  ends_on: dateSchema
    .nullable()
    .describe("The last day, YYYY-MM-DD. Null when nobody knows it yet."),
  checklist: checklistSchema,
  focus: z
    .literal(true)
    .describe(
      "Puts it in focus now, in the place of another chapter. One that begins takes the focus by itself, so leave it out unless the user asks for it.",
    ),
};

/** What one request makes and then points to. `refs.ts` puts the ID in its place. */
export const REF = /^new-[1-9]\d?$/;
const ref = (thing: string) =>
  z
    .string()
    .regex(REF, { error: "common:validation.id" })
    .optional()
    .describe(
      `A name for this new ${thing}, "new-1" to "new-99". Give it only when a later command of the same request points to it.`,
    );
const idOrRef = z.union([id(), z.string().regex(REF)], {
  error: "common:validation.id",
});
const placeOrNew = idOrRef
  .nullable()
  .describe(
    `${missionFields.place_id.description} For a place saved earlier in the same request, use its \`ref\`.`,
  );
const afterOrNew = z
  .array(idOrRef)
  .max(10, { error: "mission:validation.after_many" })
  .describe(
    `${missionFields.after.description} For a mission made earlier in the same request, use its \`ref\`.`,
  );

const chapterId = id().describe("ID of a chapter from the snapshot.");
const chapterOrNew = idOrRef
  .nullable()
  .describe(
    "ID of the chapter that it belongs to, from the snapshot. For a chapter made earlier in the same request, use its `ref`. Null for none.",
  );

const missionId = id().describe("ID of a mission from the snapshot.");
const occurrenceDate = dateSchema
  .optional()
  .describe(
    "The date it counts for, YYYY-MM-DD. Leave it out for the current one.",
  );

/* Areas ----------------------------------------------------------------- */

const cellSchema = z
  .string()
  .regex(/^10\/(\d{1,3}|10[01]\d|102[0-3])\/(\d{1,3}|10[01]\d|102[0-3])$/)
  .transform((cell) => cell as Cell);

/** The snapshot holds no areas, so the AI calls one by its name. */
const areaFields = {
  area_name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .optional()
    .describe("The name of the area, as the user says it, such as a city."),
  // It decides when it is given. The name is then only for the question.
  area_id: id().optional().meta({ ai: false }),
};
const someArea = (
  ctx: z.core.ParsePayload<{ area_name?: string; area_id?: string }>,
) => {
  if (!ctx.value.area_name && !ctx.value.area_id)
    issuesInto(ctx.issues, ctx.value)("area_name", "area:validation.which");
};

/* Commands -------------------------------------------------------------- */

type Issue = (path: string, message: string) => void;

const issuesInto =
  (ctx: z.core.ParsePayload["issues"], input: unknown): Issue =>
  (path, message) =>
    ctx.push({ code: "custom", path: [path], message, input });

/** Rules between dates and recurrence that both create and update must keep. */
function checkDates(
  args: {
    starts_on?: string;
    ends_on?: string | null;
    due_on?: string | null;
    recurrence?: { type: string };
  },
  repeats: boolean | undefined,
  issue: Issue,
) {
  if (repeats === true && args.due_on)
    issue("due_on", "mission:validation.due_on_repeating");
  if (repeats === false && args.ends_on)
    issue("ends_on", "mission:validation.ends_on_once");
  if (args.starts_on && args.due_on && args.due_on < args.starts_on)
    issue("due_on", "mission:validation.due_on_early");
  if (args.starts_on && args.ends_on && args.ends_on < args.starts_on)
    issue("ends_on", "mission:validation.ends_on_early");
}

function checkChapterDates(
  args: { starts_on?: string; ends_on?: string | null },
  issues: z.core.ParsePayload["issues"],
) {
  if (args.starts_on && args.ends_on && args.ends_on < args.starts_on)
    issuesInto(issues, args)("ends_on", "chapter:validation.ends_on_early");
}

export const commandSchemas = {
  create_mission: z
    .strictObject({
      ref: ref("mission"),
      title: missionFields.title,
      kind: missionFields.kind,
      place_id: placeOrNew.optional(),
      starts_on: missionFields.starts_on.optional(),
      ends_on: missionFields.ends_on.optional(),
      due_on: missionFields.due_on.optional(),
      window_start: missionFields.window_start.optional(),
      window_end: missionFields.window_end.optional(),
      recurrence: missionFields.recurrence.optional(),
      days: missionDays
        .optional()
        .describe(
          "Times for single dates of a repeating mission, 1 to 62 of them. Needs a `recurrence` other than `once`.",
        ),
      after: afterOrNew.optional(),
      estimate_minutes: missionFields.estimate_minutes.optional(),
      notes: missionFields.notes.optional(),
      chapter_id: chapterOrNew.optional(),
      optional: missionFields.optional.optional(),
      checklist: checklistSchema.optional(),
    })
    .check((ctx) => {
      const issue = issuesInto(ctx.issues, ctx.value);
      const repeats = (ctx.value.recurrence?.type ?? "once") !== "once";
      checkDates(ctx.value, repeats, issue);
      if (ctx.value.days && !repeats)
        issue("days", "mission:validation.days_once");
    })
    .describe(
      "Add a new mission to the map. Use it when the user names something they have to do or want to do. Leave out every field the user did not mention.",
    ),

  update_mission: z
    .strictObject({
      mission_id: missionId,
      title: missionFields.title.optional(),
      kind: missionFields.kind.optional(),
      place_id: placeOrNew.optional(),
      starts_on: missionFields.starts_on.optional(),
      ends_on: missionFields.ends_on.optional(),
      due_on: missionFields.due_on.optional(),
      window_start: missionFields.window_start.optional(),
      window_end: missionFields.window_end.optional(),
      recurrence: missionFields.recurrence.optional(),
      after: afterOrNew.optional(),
      estimate_minutes: missionFields.estimate_minutes.optional(),
      notes: missionFields.notes.optional(),
      chapter_id: chapterOrNew.optional(),
      optional: missionFields.optional.optional(),
      checklist: checklistSchema.optional(),
    })
    .check((ctx) => {
      const issue = issuesInto(ctx.issues, ctx.value);
      const type = ctx.value.recurrence?.type;
      checkDates(ctx.value, type && type !== "once", issue);
      if (Object.keys(ctx.value).length < 2)
        issue("mission_id", "common:validation.nothing_to_change");
    })
    .describe(
      "Change an existing mission for good. Send only the fields that change; null clears one. To change the time on single dates, use `set_days` instead.",
    ),

  set_days: z
    .strictObject({
      mission_id: missionId,
      days: missionDays.describe(
        "The dates to change, 1 to 62 of them. Dates that are not listed stay as they are.",
      ),
    })
    .describe(
      "Set, move or cancel single dates of a repeating mission, for example when the user reads out this week's roster or says that one day is different. Not possible for a one-time mission.",
    ),

  delete_mission: z
    .strictObject({ mission_id: missionId })
    .describe(
      "Remove a mission completely. To leave out one day, use `skip` or `set_days` instead.",
    ),

  create_chapter: z
    .strictObject({
      ref: ref("chapter"),
      title: chapterFields.title,
      starts_on: chapterFields.starts_on.optional(),
      ends_on: chapterFields.ends_on.optional(),
      checklist: checklistSchema.optional(),
      focus: chapterFields.focus.optional(),
    })
    .check((ctx) => checkChapterDates(ctx.value, ctx.issues))
    .describe(
      "Begin a chapter: missions that belong together for some time, such as a trip, a move or a month of exams. Then add its missions with `create_mission` and `chapter_id`. Not for a single errand.",
    ),

  update_chapter: z
    .strictObject({
      chapter_id: chapterId,
      title: chapterFields.title.optional(),
      starts_on: chapterFields.starts_on.optional(),
      ends_on: chapterFields.ends_on.optional(),
      checklist: checklistSchema.optional(),
      focus: chapterFields.focus.optional(),
      ended: z
        .boolean()
        .optional()
        .describe(
          "True ends it now, also when something in it is not done. False opens it again. It ends by itself when all that must be done is done, or its last day is over.",
        ),
    })
    .check((ctx) => {
      checkChapterDates(ctx.value, ctx.issues);
      if (Object.keys(ctx.value).length < 2)
        issuesInto(ctx.issues, ctx.value)(
          "chapter_id",
          "common:validation.nothing_to_change",
        );
    })
    .describe(
      "Change a chapter. Send only the fields that change. Its missions keep their days: to move all of it, use `move_chapter`.",
    ),

  move_chapter: z
    .strictObject({
      chapter_id: chapterId,
      days: z
        .int()
        .min(-366, { error: "chapter:validation.days" })
        .max(366, { error: "chapter:validation.days" })
        .refine((days) => days !== 0, { error: "chapter:validation.days" })
        .describe("How many days later, or earlier when it is negative."),
    })
    .describe(
      "Move a whole chapter: its days, and those of all its missions that are not finished. Use it when a trip is a day later, for example.",
    ),

  delete_chapter: z
    .strictObject({
      chapter_id: chapterId,
      with_missions: z
        .boolean()
        .default(false)
        .describe(
          "True also deletes all its missions. Only when the user clearly wants that. Otherwise they stay, without a chapter.",
        ),
    })
    .describe(
      "Remove a chapter. One that is over needs no deleting: it stays as a memory.",
    ),

  tick_items: z
    .strictObject({
      mission_id: missionId.optional(),
      chapter_id: chapterId.optional(),
      items: z
        .array(itemText)
        .min(1)
        .max(100)
        .describe("The texts of the items, as they are in the snapshot."),
      ticked: z
        .boolean()
        .default(true)
        .describe("False takes the ticks off again."),
    })
    .check((ctx) => {
      const { mission_id, chapter_id } = ctx.value;
      if ((mission_id === undefined) === (chapter_id === undefined))
        issuesInto(ctx.issues, ctx.value)("mission_id", "common:validation.id");
    })
    .describe(
      "Tick items of a checklist, such as something that is packed. Give exactly one of `mission_id` or `chapter_id`.",
    ),

  save_place: z
    .strictObject({
      ref: ref("place"),
      name: placeFields.name,
      use_current_location: z
        .literal(true)
        .optional()
        .describe(
          "True to save where the user is now. The device adds the position; you never see it.",
        ),
      search_result_id: z
        .string()
        .min(1)
        .optional()
        .describe("The `osm_id` of a result that `find_place` returned."),
      place_id: id()
        .optional()
        .describe("ID of a saved place from the snapshot, to edit that place."),
      aliases: placeFields.aliases.optional(),
      category: placeFields.category.optional(),
      opening_rules: placeFields.opening_rules.optional(),
      arrival_radius_m: placeFields.arrival_radius_m.optional(),
      notes: placeFields.notes.optional(),
      // Coordinates never go to or come from the AI. The form and the pin drop
      // use this field, for a new place or together with `place_id` to move one.
      position: positionSchema.optional().meta({ ai: false }),
    })
    .check((ctx) => {
      const issue = issuesInto(ctx.issues, ctx.value);
      const { use_current_location, search_result_id, place_id, position } =
        ctx.value;
      const origins = [use_current_location, search_result_id, position];
      const given = origins.filter((origin) => origin !== undefined).length;
      if (given + (place_id ? 1 : 0) === 0)
        issue("position", "place:validation.position_required");
      if (given > 1 || (place_id && (use_current_location || search_result_id)))
        issue("position", "place:validation.position_conflict");
    })
    .describe(
      "Save a place in the user's place book, or edit one. Give exactly one of `use_current_location`, `search_result_id` or `place_id`. When editing, send `name` and only the other fields that change.",
    ),

  delete_place: z
    .strictObject({
      place_id: id().describe("ID of a saved place from the snapshot."),
    })
    .describe(
      "Remove a place from the place book. Missions there stay, without a place.",
    ),

  start_navigation: z
    .strictObject({ mission_id: missionId })
    .describe(
      "Start a mission now and open directions to its place. Use it when the user says they are leaving or asks to be taken there.",
    ),

  complete: z
    .strictObject({ mission_id: missionId, occurrence_date: occurrenceDate })
    .describe("Mark a mission as done. Use it when the user says it is done."),

  skip: z
    .strictObject({ mission_id: missionId, occurrence_date: occurrenceDate })
    .describe(
      "Skip a mission this time. It counts as settled, so missions that wait for it unlock. A repeating mission comes back on its next date.",
    ),

  // Only the position says this, never a person or the AI: see `policy.ts`.
  arrive: z
    .strictObject({ mission_id: missionId, occurrence_date: occurrenceDate })
    .meta({ ai: false }),

  unlock_area: z
    .strictObject({
      place_name: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .optional()
        .describe(
          "The name of a city or a place, with the country if the user said it.",
        ),
      place_id: id()
        .optional()
        .describe("ID of a saved place from the snapshot."),
      search_result_id: z
        .string()
        .min(1)
        .optional()
        .describe("The `osm_id` of a result that `find_place` returned."),
      // Where the map looks. The AI knows names only, and the app looks them up.
      cells: z.array(cellSchema).min(1).max(4).optional().meta({ ai: false }),
    })
    .check((ctx) => {
      const { place_name, place_id, search_result_id, cells } = ctx.value;
      const given = [place_id, search_result_id, cells ?? place_name].filter(
        (origin) => origin !== undefined,
      );
      // With `cells`, the name is only what the area is called.
      if (given.length !== 1)
        issuesInto(ctx.issues, ctx.value)(
          "place_name",
          "area:validation.which",
        );
    })
    .describe(
      "Unlock the map of a part of the world, about 30 km wide, with all its streets. It then works without a connection too. Use it when the user asks for the map of a city or of the area around a place. Give exactly one of `place_name`, `place_id` or `search_result_id`. It takes a minute, so never say that it is ready.",
    ),

  remove_area: z
    .strictObject(areaFields)
    .check(someArea)
    .describe(
      "Remove an unlocked part of the map. Use it only when the user asks for it. Give `area_name`.",
    ),

  set_home_area: z
    .strictObject(areaFields)
    .check(someArea)
    .describe(
      "Choose which unlocked part of the map is the home area, the one that always stays. Give `area_name`.",
    ),

  undo: z
    .strictObject({
      event_id: id()
        .optional()
        .describe("Leave it out to undo the last request as a whole."),
    })
    .describe(
      "Undo the last change, or one given change. Use it when the user takes something back.",
    ),

  find_place: z
    .strictObject({
      query: z
        .string()
        .trim()
        .min(2, { error: "place:validation.query_short" })
        .max(200)
        .describe("A name, with the area if the user said it."),
    })
    .describe(
      "Search public map data for a place that is not in the place book yet. Then use `save_place` with the `osm_id` of a result.",
    ),

  list_missions: z
    .strictObject({
      kind: z.enum(MISSION_KINDS).optional(),
      status: z.enum(MISSION_STATUSES).optional(),
    })
    .describe(
      "List missions with their current status, with optional filters.",
    ),
} as const;

const isShown = (schema: unknown) => (schema as z.ZodType).meta()?.ai !== false;

/** The same schema, checks included, without the fields marked `ai: false`. */
function withoutHidden<Schema extends z.ZodObject>(schema: Schema): Schema {
  const shown = Object.entries(schema.shape).filter(([, field]) =>
    isShown(field),
  );
  if (shown.length === Object.keys(schema.shape).length) return schema;
  return schema
    .clone({ ...schema.def, shape: Object.fromEntries(shown) })
    .describe(schema.description ?? "") as Schema;
}

/**
 * What the AI is given and is held to. The contract file is generated from
 * these, and the dispatcher checks commands from an AI source with them. A
 * hidden command is missing here, so look before you use a name.
 */
export const aiCommandSchemas = Object.fromEntries(
  Object.entries(commandSchemas)
    .filter(([, schema]) => isShown(schema))
    .map(([name, schema]) => [name, withoutHidden(schema as z.ZodObject)]),
) as typeof commandSchemas;

export type CommandName = keyof typeof commandSchemas;
/** The commands of the contract file: all but the hidden ones. */
export type AiCommandName = Exclude<CommandName, "arrive">;
export const COMMAND_NAMES = Object.keys(aiCommandSchemas) as AiCommandName[];

/** What a caller passes. Defaults may be left out. */
export type CommandInput<Name extends CommandName> = z.input<
  (typeof commandSchemas)[Name]
>;

/** What the dispatcher works with after validation. */
export type CommandArgs<Name extends CommandName> = z.output<
  (typeof commandSchemas)[Name]
>;

/** A command as a caller writes it. */
export type Command = {
  [Name in CommandName]: { name: Name; args: CommandInput<Name> };
}[CommandName];

/** A command whose arguments passed the schema. */
export type ValidCommand = {
  [Name in CommandName]: { name: Name; args: CommandArgs<Name> };
}[CommandName];
