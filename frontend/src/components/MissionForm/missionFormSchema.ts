import type { Command, CommandInput } from "@/commands";
import { commandSchemas } from "@/commands/schemas";
import type { CommandError } from "@/commands/types";
import type { ChapterRead } from "@/types/chapter/chapter";
import {
  MISSION_KINDS,
  type MissionDay,
  type MissionRead,
} from "@/types/mission/mission";
import type { IsoWeekday } from "@/types/place/place";
import { HTTPError } from "@/Utils/request/types";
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
    chapter: z.string(),
    optional: z.boolean(),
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
    checklist: z.array(z.string()),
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
  if (name === "chapter_id") return "chapter";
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

/** What this device saved before there were lists has none. */
const textsOf = (mission?: Partial<MissionRead>) =>
  mission?.checklist?.map(({ text }) => text) ?? [];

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
    chapter_id: none(values.chapter),
    // Means nothing without a chapter, where the switch is not shown.
    optional: values.chapter !== "" && values.optional,
    starts_on: values.starts_on,
    due_on: once ? none(values.due_on) : null,
    ends_on: once ? null : none(values.ends_on),
    window_start: roster ? null : none(values.window_start),
    window_end: roster ? null : none(values.window_end),
    recurrence: recurrenceOf(values),
    after: values.after,
    checklist: values.checklist,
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
  // Dates are only sent for a roster, and only the ones the roster shows.
  if (values.repeat !== "roster") return [];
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
  /** The chapter that a new mission is for. It begins with it, at the earliest. */
  chapter?: Pick<ChapterRead, "id" | "starts_on">,
): MissionFormValues {
  const start =
    chapter && chapter.starts_on > today ? chapter.starts_on : today;
  const recurrence = mission?.recurrence;
  return {
    title: mission?.title ?? "",
    kind: mission?.kind ?? "chore",
    place: mission?.place ?? "",
    chapter: mission?.chapter ?? chapter?.id ?? "",
    optional: mission?.optional ?? false,
    starts_on: mission?.starts_on ?? start,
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
    checklist: textsOf(mission),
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
    chapter_id: mission.chapter ?? null,
    optional: mission.optional ?? false,
    starts_on: mission.starts_on,
    due_on: mission.due_on,
    ends_on: mission.ends_on,
    window_start: mission.window_start,
    window_end: mission.window_end,
    recurrence: recurrenceKey(mission.recurrence),
    after: mission.after,
    checklist: textsOf(mission),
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

/** Days the form has touched that now equal what the mission has. */
function settledDays(values: MissionFormValues, mission?: MissionRead) {
  return Object.fromEntries(
    Object.entries(values.days).filter(([date, row]) => {
      const was = dayBefore(mission, date);
      return !(
        row.on === was.on &&
        (!row.on ||
          (row.window_start === was.window_start &&
            row.window_end === was.window_end))
      );
    }),
  );
}

/**
 * Whether the user has changed anything, by values rather than by touches.
 * Against the mission the form opened with, a saved one counts what would be
 * sent. A new one counts values that differ from the start.
 */
export function formChanged(
  values: MissionFormValues,
  initial: MissionFormValues,
  opened?: MissionRead,
): boolean {
  if (opened) return missionCommands(values, opened).length > 0;
  const withDays = (value: MissionFormValues) => ({
    ...value,
    days: settledDays(value),
  });
  return !same(withDays(values), withDays(initial));
}

/**
 * When the form may leave without asking. Used for the in-app blocker and for
 * the browser's own reload prompt, so both ask under the same rule.
 */
export function mustAskBeforeLeaving({
  changed,
  saved,
}: {
  changed: boolean;
  saved: boolean;
}) {
  return changed && !saved;
}

/** What a failed save says, per field, with messages translated like `FormMessage`. */
export function failuresOf(
  error: CommandError,
  chosen: { id: string; title: string }[],
  translate: (key: string, options?: Record<string, string>) => string,
): { field: keyof MissionFormValues | "root"; message: string }[] {
  const cycle =
    error.cause instanceof HTTPError &&
    error.cause.errors.some(({ type }) => type === "cycle");
  if (cycle) {
    const [only] = chosen.length === 1 ? chosen : [];
    return [
      {
        field: "after",
        message: only
          ? translate("mission:error_cycle", { title: only.title })
          : (error.detail ?? translate("mission:error_save")),
      },
    ];
  }
  if (error.fields.length === 0)
    return [
      {
        field: "root",
        message: error.detail ?? translate("mission:error_save"),
      },
    ];
  return error.fields.map(({ path, message }) => ({
    field: fieldFor(path.split(".")),
    message: translate(message),
  }));
}

/** A batch that failed after some of it was written: take the writes back first. */
export async function undoThenShow(
  undo: (() => Promise<unknown>) | null,
  show: () => void,
) {
  if (undo) await undo();
  show();
}
