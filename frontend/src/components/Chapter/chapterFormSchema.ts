import type { Command, CommandInput } from "@/commands";
import { commandSchemas } from "@/commands/schemas";
import { addDays, daysBetween } from "@/engine/time";
import type { ChapterRead } from "@/types/chapter/chapter";
import { z } from "zod";

/** A chapter moves by at most this many days: the limit of `move_chapter`. */
const MOST_DAYS = 366;

/** The form's values, as the fields show them. Dates are text, and `""` is none. */
export interface ChapterFormValues {
  title: string;
  starts_on: string;
  ends_on: string;
  checklist: string[];
  /** Whether the missions go along when the first day changes. */
  move: boolean;
}

export const chapterFormValues = (
  chapter: ChapterRead | undefined,
  today: string,
): ChapterFormValues => ({
  title: chapter?.title ?? "",
  starts_on: chapter?.starts_on ?? today,
  ends_on: chapter?.ends_on ?? "",
  checklist: chapter?.checklist.map(({ text }) => text) ?? [],
  move: true,
});

const chapterArgs = ({
  title,
  starts_on,
  ends_on,
  checklist,
}: ChapterFormValues) =>
  ({
    title: title.trim(),
    starts_on,
    ends_on: ends_on || null,
    checklist,
  }) satisfies CommandInput<"create_chapter">;

/** How many days later it begins than before. 0 while the date is only half typed. */
export const daysLater = (chapter: ChapterRead, starts_on: string) =>
  daysBetween(chapter.starts_on, starts_on) || 0;

/** How many days the missions move, or 0. */
export const movedBy = (values: ChapterFormValues, chapter?: ChapterRead) =>
  chapter && values.move ? daysLater(chapter, values.starts_on) : 0;

/**
 * The last day that goes with another first day, so that a trip keeps its length. Null
 * while the first day is no date, or one that is only half typed.
 */
export function movedEnd(chapter: ChapterRead, starts_on: string) {
  const days = daysBetween(chapter.starts_on, starts_on);
  // Not a number is not small either.
  return chapter.ends_on && Math.abs(days) <= MOST_DAYS
    ? addDays(chapter.ends_on, days)
    : null;
}

const FIELDS = ["title", "starts_on", "ends_on", "checklist"] as const;
export type ChapterField = (typeof FIELDS)[number];

/** The form field that shows a problem, or "root" for the footer. */
export const fieldFor = (path: string): ChapterField | "root" =>
  FIELDS.find((field) => field === path.split(".")[0]) ?? "root";

/** The command's own rules decide what is wrong. */
export const chapterFormSchema = (chapter?: ChapterRead) =>
  z
    .object({
      title: z.string(),
      starts_on: z.string(),
      ends_on: z.string(),
      checklist: z.array(z.string()),
      move: z.boolean(),
    })
    .superRefine((values, ctx) => {
      const problem = (path: string, message: string) =>
        ctx.addIssue({ code: "custom", path: [fieldFor(path)], message });
      const checked = commandSchemas.create_chapter.safeParse(
        chapterArgs(values),
      );
      for (const { path, message } of checked.error?.issues ?? [])
        problem(path.map(String).join("."), message);
      if (Math.abs(movedBy(values, chapter)) > MOST_DAYS)
        problem("starts_on", "chapter:validation.days");
    });

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

const fieldsOf = (chapter: ChapterRead): Record<ChapterField, unknown> => ({
  title: chapter.title,
  starts_on: chapter.starts_on,
  ends_on: chapter.ends_on,
  checklist: chapter.checklist.map(({ text }) => text),
});

/**
 * What the form asks the dispatcher to do. A saved chapter moves first, with its
 * missions, and then changes in what is still different. Only what I have changed since
 * the form `opened` is sent, and the days are counted from where the chapter is `now`:
 * an agent may have moved it in the meantime.
 */
export function chapterCommands(
  values: ChapterFormValues,
  opened?: ChapterRead,
  now = opened,
): Command[] {
  const args = chapterArgs(values);
  if (!opened || !now) return [{ name: "create_chapter", args }];

  const chapter_id = opened.id;
  const old = fieldsOf(opened);
  // The last day went along in the form too. Only another one is a wish of its own.
  if (values.move)
    old.ends_on = movedEnd(opened, values.starts_on) ?? old.ends_on;
  const mine = FIELDS.filter((field) => !same(args[field], old[field]));
  const days = mine.includes("starts_on") ? movedBy(values, now) : 0;
  const moved = {
    ...fieldsOf(now),
    starts_on: addDays(now.starts_on, days),
    ends_on: now.ends_on && addDays(now.ends_on, days),
  };
  const changed = Object.fromEntries(
    mine
      .filter((field) => !same(args[field], moved[field]))
      .map((field) => [field, args[field]]),
  );
  return [
    ...(days === 0
      ? []
      : [{ name: "move_chapter" as const, args: { chapter_id, days } }]),
    ...(Object.keys(changed).length === 0
      ? []
      : [
          { name: "update_chapter" as const, args: { chapter_id, ...changed } },
        ]),
  ];
}
