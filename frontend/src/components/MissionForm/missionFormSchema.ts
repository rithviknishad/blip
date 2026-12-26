import type { Command, CommandInput } from "@/commands";
import { commandSchemas } from "@/commands/schemas";
import {
  MISSION_KINDS,
  type MissionDay,
  type MissionRead,
} from "@/types/mission/mission";
import type { IsoWeekday } from "@/types/place/place";
import { z } from "zod";

export const REPEATS = [
  "once",
  "daily",
  "weekly",
  "monthly",
  "roster",
] as const;
export type Repeat = (typeof REPEATS)[number];

/**
 * The form's values, as the fields show them. Dates and times are text, and
 * `""` is none. `days` holds only the dates the roster editor has touched.
 */
export const missionFormSchema = z
  .object({
    title: z.string(),
    kind: z.enum(MISSION_KINDS),
    place: z.string(),
    starts_on: z.string(),
    due_on: z.string(),
    ends_on: z.string(),
    window_start: z.string(),
    window_end: z.string(),
    repeat: z.enum(REPEATS),
    every: z.number(),
    weekdays: z.array(z.number()),
    day_of_month: z.number(),
    days: z.record(
      z.string(),
      z.object({
        on: z.boolean(),
        window_start: z.string(),
        window_end: z.string(),
      }),
    ),
    after: z.array(z.string()),
    estimate_minutes: z.string(),
    notes: z.string(),
  })
  .superRefine((values, ctx) => {
    // The command's own rules decide what is wrong. Its paths name the field.
    const checked = commandSchemas.create_mission.safeParse(
      missionArgs(values),
    );
    if (checked.success) return;
    for (const issue of checked.error.issues)
      ctx.addIssue({
        code: "custom",
        path: [fieldFor(issue.path.map(String))],
        message: issue.message,
      });
  });

export type MissionFormValues = z.infer<typeof missionFormSchema>;
export type DayValue = MissionFormValues["days"][string];

/** The form field that shows a problem, or "root" for the footer. */
export function fieldFor(path: string[]): keyof MissionFormValues | "root" {
  const [name = "", sub = ""] = path;
  if (name === "place_id") return "place";
  if (name === "recurrence")
    return (
      (
        {
          every: "every",
          days: "weekdays",
          day_of_month: "day_of_month",
        } as const
      )[sub as "every"] ?? "repeat"
    );
  if (name === "after") return "after";
  if (name in missionFormSchema.shape && name !== "days")
    return name as keyof MissionFormValues;
  return "root";
}

const none = (text: string) => (text === "" ? null : text);

const estimateOf = (text: string) => (text.trim() === "" ? null : Number(text));

/** The `recurrence` the form describes. */
function recurrenceOf(values: MissionFormValues) {
  switch (values.repeat) {
    case "once":
      return { type: "once" as const };
    case "daily":
      return { type: "daily" as const, every: values.every };
    case "weekly":
      return {
        type: "weekly" as const,
        every: values.every,
        days: values.weekdays,
      };
    case "monthly":
      return {
        type: "monthly" as const,
        every: values.every,
        day_of_month: values.day_of_month,
      };
    case "roster":
      return { type: "roster" as const };
  }
}

/**
 * The fields of `create_mission` for these values. Fields that do not fit the
 * repeat are null: a due date only for `once`, an end and a time window only
 * for a pattern. A roster has its times per date instead.
 */
export function missionArgs(
  values: MissionFormValues,
): CommandInput<"create_mission"> {
  const once = values.repeat === "once";
  const roster = values.repeat === "roster";
  return {
    title: values.title.trim(),
    kind: values.kind,
    place_id: none(values.place),
    starts_on: values.starts_on,
    due_on: once ? none(values.due_on) : null,
    ends_on: once ? null : none(values.ends_on),
    window_start: roster ? null : none(values.window_start),
    window_end: roster ? null : none(values.window_end),
    recurrence: recurrenceOf(values),
    after: values.after,
    estimate_minutes: estimateOf(values.estimate_minutes),
    notes: values.notes,
  };
}

/** What a date of a mission was before the form. No override means no turn. */
export function dayBefore(
  mission: MissionRead | undefined,
  date: string,
): DayValue {
  const override = mission?.overrides.find((day) => day.date === date);
  if (!override || override.cancelled)
    return { on: false, window_start: "", window_end: "" };
  return {
    on: true,
    window_start: override.window_start ?? "",
    window_end: override.window_end ?? "",
  };
}

/** The dates the user changed, as `set_days` wants them. */
function changedDays(
  values: MissionFormValues,
  mission?: MissionRead,
): MissionDay[] {
  // A one-time mission has no times for single dates.
  if (values.repeat === "once") return [];
  return Object.entries(values.days)
    .flatMap(([date, now]) => {
      const was = dayBefore(mission, date);
      if (
        now.on === was.on &&
        (!now.on ||
          (none(now.window_start) === none(was.window_start) &&
            none(now.window_end) === none(was.window_end)))
      )
        return [];
      return [
        {
          date,
          window_start: now.on ? none(now.window_start) : null,
          window_end: now.on ? none(now.window_end) : null,
          cancelled: !now.on,
        },
      ];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Makes a day of the week of an ISO date, 1 is Monday. */
export function isoWeekday(date: string): IsoWeekday {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return (day === 0 ? 7 : day) as IsoWeekday;
}

export function missionFormValues(
  mission: MissionRead | undefined,
  today: string,
): MissionFormValues {
  const recurrence = mission?.recurrence;
  return {
    title: mission?.title ?? "",
    kind: mission?.kind ?? "chore",
    place: mission?.place ?? "",
    starts_on: mission?.starts_on ?? today,
    due_on: mission?.due_on ?? "",
    ends_on: mission?.ends_on ?? "",
    window_start: mission?.window_start ?? "",
    window_end: mission?.window_end ?? "",
    repeat: recurrence?.type ?? "once",
    every: recurrence && "every" in recurrence ? recurrence.every : 1,
    weekdays:
      recurrence?.type === "weekly"
        ? [...recurrence.days]
        : [isoWeekday(today)],
    day_of_month:
      recurrence?.type === "monthly"
        ? recurrence.day_of_month
        : Number(today.slice(8, 10)),
    days: {},
    after: mission?.after ?? [],
    estimate_minutes: mission?.estimate_minutes?.toString() ?? "",
    notes: mission?.notes ?? "",
  };
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Recurrence in one fixed shape, so the server's key order does not matter. */
function recurrenceKey(recurrence: object) {
  const r: {
    type?: unknown;
    every?: unknown;
    days?: unknown;
    day_of_month?: unknown;
  } = recurrence;
  return JSON.stringify([
    r.type ?? null,
    r.every ?? null,
    r.days ?? null,
    r.day_of_month ?? null,
  ]);
}

/**
 * What the form asks the dispatcher to do, in order. A new mission gives one
 * `create_mission`. A saved one gives `update_mission` with only the fields
 * that changed, then `set_days` with only the dates that changed. Nothing
 * changed gives an empty list.
 */
export function missionCommands(
  values: MissionFormValues,
  mission?: MissionRead,
): Command[] {
  const args = missionArgs(values);
  const days = changedDays(values, mission);

  if (!mission) {
    return [
      {
        name: "create_mission",
        args: days.length > 0 ? { ...args, days } : args,
      },
    ];
  }

  const before: Record<string, unknown> = {
    title: mission.title,
    kind: mission.kind,
    place_id: mission.place,
    starts_on: mission.starts_on,
    due_on: mission.due_on,
    ends_on: mission.ends_on,
    window_start: mission.window_start,
    window_end: mission.window_end,
    recurrence: recurrenceKey(mission.recurrence),
    after: mission.after,
    estimate_minutes: mission.estimate_minutes,
    notes: mission.notes,
  };
  const changed = Object.fromEntries(
    Object.entries(args).filter(([key, value]) =>
      key === "recurrence"
        ? recurrenceKey(value as object) !== before.recurrence
        : !same(value, before[key]),
    ),
  );

  const commands: Command[] = [];
  if (Object.keys(changed).length > 0)
    commands.push({
      name: "update_mission",
      args: { mission_id: mission.id, ...changed },
    });
  if (days.length > 0)
    commands.push({ name: "set_days", args: { mission_id: mission.id, days } });
  return commands;
}
