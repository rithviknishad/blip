/** The request bodies of docs/contracts/README.md. Unknown fields are refused. */
import { z } from "zod";

const name = z.string().trim().min(1).max(120);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const date = z.iso.date();
const days = z.array(z.int().min(1).max(7)).min(1);
const every = z.int().min(1).max(52).default(1);

const placeFields = {
  name,
  aliases: z.array(name).max(10),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  arrival_radius_m: z.int().min(20).max(1000),
  category: z.enum([
    "home",
    "work",
    "food",
    "shop",
    "service",
    "transport",
    "outdoors",
    "culture",
    "health",
    "other",
  ]),
  opening_rules: z.array(z.strictObject({ days, open: time, close: time })),
  source: z.enum(["pin", "current_location", "osm"]),
  notes: z.string(),
};

const checklist = z
  .array(z.strictObject({ id: z.uuid(), text: name }))
  .max(100)
  .refine(
    (items) => new Set(items.map((item) => item.id)).size === items.length,
  );

const chapterFields = {
  title: name,
  starts_on: date,
  ends_on: date.nullable(),
  focused_at: z.iso.datetime({ offset: true }).nullable(),
  ended_at: z.iso.datetime({ offset: true }).nullable(),
  checklist,
};

const missionFields = {
  title: name,
  kind: z.enum(["main", "chore", "exploration"]),
  place: z.uuid().nullable(),
  starts_on: date,
  ends_on: date.nullable(),
  due_on: date.nullable(),
  window_start: time.nullable(),
  window_end: time.nullable(),
  recurrence: z.discriminatedUnion("type", [
    z.strictObject({ type: z.literal("once") }),
    z.strictObject({ type: z.literal("daily"), every }),
    z.strictObject({ type: z.literal("weekly"), every, days }),
    z.strictObject({
      type: z.literal("monthly"),
      every,
      day_of_month: z.int().min(1).max(31),
    }),
    z.strictObject({ type: z.literal("roster") }),
  ]),
  after: z.array(z.uuid()).max(10),
  estimate_minutes: z.int().min(1).max(1440).nullable(),
  notes: z.string(),
  chapter: z.uuid().nullable(),
  optional: z.boolean(),
  checklist,
};

const id = z.uuid().optional();
const snapshot = z.strictObject({
  now: z.string(),
  weekday: z.string(),
  timezone: z.string(),
  missions: z.array(z.looseObject({ id: z.string() })),
  places: z.array(z.looseObject({ id: z.string() })),
  chapters: z.array(z.looseObject({ id: z.string() })),
});

export const bodies = {
  placeCreate: z.strictObject({
    ...placeFields,
    id,
    aliases: placeFields.aliases.default([]),
    arrival_radius_m: placeFields.arrival_radius_m.default(100),
    category: placeFields.category.default("other"),
    opening_rules: placeFields.opening_rules.default([]),
    notes: placeFields.notes.default(""),
  }),
  placeUpdate: z.strictObject(placeFields).partial(),
  missionCreate: z.strictObject({
    ...missionFields,
    id,
    place: missionFields.place.default(null),
    ends_on: missionFields.ends_on.default(null),
    due_on: missionFields.due_on.default(null),
    window_start: missionFields.window_start.default(null),
    window_end: missionFields.window_end.default(null),
    recurrence: missionFields.recurrence.default({ type: "once" }),
    after: missionFields.after.default([]),
    estimate_minutes: missionFields.estimate_minutes.default(null),
    notes: missionFields.notes.default(""),
    chapter: missionFields.chapter.default(null),
    optional: missionFields.optional.default(false),
    checklist: missionFields.checklist.default([]),
  }),
  missionUpdate: z.strictObject(missionFields).partial(),
  chapterCreate: z.strictObject({
    ...chapterFields,
    id,
    ends_on: chapterFields.ends_on.default(null),
    focused_at: chapterFields.focused_at.default(null),
    ended_at: chapterFields.ended_at.default(null),
    checklist: chapterFields.checklist.default([]),
  }),
  chapterUpdate: z.strictObject(chapterFields).partial(),
  chapterMove: z.strictObject({
    days: z
      .int()
      .min(-366)
      .max(366)
      .refine((days) => days !== 0),
    missions: z.array(z.uuid()).max(200).default([]),
  }),
  tick: z.strictObject({
    items: z.array(z.uuid()).min(1).max(100),
    ticked_for: date.nullable(),
  }),
  setDays: z.strictObject({
    days: z
      .array(
        z.strictObject({
          date,
          window_start: time.nullable().default(null),
          window_end: time.nullable().default(null),
          cancelled: z.boolean().default(false),
        }),
      )
      .min(1)
      .max(62)
      .refine((list) => new Set(list.map((d) => d.date)).size === list.length),
  }),
  record: z.strictObject({
    verb: z.enum(["started", "arrived", "completed", "skipped"]),
    occurrence_date: date,
  }),
  undo: z.strictObject({ scope: z.enum(["event", "batch"]).default("event") }),
  userUpdate: z.strictObject({ timezone: z.string().min(1) }).partial(),
  area: z.strictObject({
    cell: z
      .string()
      .regex(/^10\/\d{1,4}\/\d{1,4}$/)
      .refine((cell) =>
        cell
          .split("/")
          .slice(1)
          .every((n) => Number(n) < 1024),
      ),
    name: z.string().max(120).default(""),
  }),
  areaByName: z.strictObject({ name: z.string().trim().min(2).max(120) }),
  areaUpdate: z
    .strictObject({ name: z.string().max(120), is_home: z.boolean() })
    .partial(),
  token: z.strictObject({
    name: z.string().min(1).max(60),
    read_only: z.boolean().default(false),
  }),
  alertSettings: z
    .strictObject({
      minutes_before: z.literal([5, 15, 30]),
      quiet_from: time,
      quiet_to: time,
    })
    .partial(),
  alertPlan: z
    .array(
      z.strictObject({
        mission_id: z.uuid(),
        occurrence_date: date,
        kind: z.enum(["starts", "opens", "overdue"]),
        at: z.iso.datetime({ offset: true }),
        about: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
      }),
    )
    .max(60)
    .refine((plan) => {
      const keys = plan.map(({ mission_id, kind, about }) =>
        [mission_id, kind, about.slice(0, 10)].join(),
      );
      return new Set(keys).size === plan.length;
    }, "Send one alert for each mission and kind on a day."),
  subscription: z.strictObject({
    endpoint: z.url(),
    keys: z.strictObject({ p256dh: z.string(), auth: z.string() }),
    expirationTime: z.number().nullish(),
  }),
  alertTest: z.strictObject({ mission_id: z.uuid().nullable().default(null) }),
  login: z.strictObject({ username: z.string(), password: z.string() }),
  refresh: z.strictObject({ refresh: z.string() }),
  aiCommand: z.strictObject({
    text: z.string().min(1).max(2000),
    earlier: z
      .array(
        z.strictObject({
          text: z.string().min(1).max(2000),
          question: z.string().min(1).max(300),
        }),
      )
      .max(3)
      .default([]),
    snapshot,
    source: z.enum(["text", "voice"]),
  }),
  aiBrief: z.strictObject({ snapshot }),
  aiSuggest: z.strictObject({
    snapshot,
    free_minutes: z.int().min(1).max(1440),
    candidates: z
      .array(
        z.strictObject({
          ref: z.string().regex(/^c\d{1,2}$/),
          name,
          category: placeFields.category,
          distance: z
            .string()
            .regex(/^about \d{1,4} (m|km)$/)
            .nullable(),
          open_until: z.string().nullable(),
        }),
      )
      .min(1)
      .max(20),
  }),
  speak: z.strictObject({ text: z.string().min(1).max(400) }),
};
