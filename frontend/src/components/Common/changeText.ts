import type { ValidCommand } from "@/commands";
import type { LocalDateTime } from "@/engine/types";
import { timeText } from "@/lib/dates";
import { dayText } from "@/lib/format";
import type { MissionKind, Recurrence } from "@/types/mission/mission";
import i18n from "i18next";

type UpdateArgs = Extract<ValidCommand, { name: "update_mission" }>["args"];

/** Finds the words for the IDs in a command, from data that is loaded. */
export interface Names {
  place: (id: string) => string;
  mission: (id: string) => string;
  chapter: (id: string) => string;
  now: LocalDateTime;
}

const KIND_WORDS = {
  main: "hud:main",
  chore: "hud:chores",
  exploration: "hud:explore",
} as const satisfies Record<MissionKind, string>;

const MINUTES = new Intl.NumberFormat("en", { style: "unit", unit: "minute" });

/** A field that the change makes empty. */
const EMPTY = "–";

/**
 * What a change of a mission does, field by field, with the names of the form:
 * "From: 4:00 PM, To: 5:00 PM". It comes from the command itself and not from
 * the AI, because it is what the user says yes to.
 */
export function changeText(args: UpdateArgs, names: Names): string {
  const day = (date: string) => dayText(`${date}T00:00`, names.now);
  const time = (value: string) => timeText(value, "en");
  const lines: [
    label:
      | "field_title"
      | "field_chapter"
      | "field_optional"
      | "field_checklist"
      | "field_kind"
      | "field_place"
      | "field_when"
      | "field_from"
      | "field_to"
      | "field_due"
      | "field_repeat"
      | "field_ends"
      | "field_after"
      | "field_estimate"
      | "field_notes",
    value: unknown,
    words: () => string,
  ][] = [
    ["field_title", args.title, () => args.title!],
    ["field_kind", args.kind, () => i18n.t(KIND_WORDS[args.kind!])],
    ["field_place", args.place_id, () => names.place(args.place_id!)],
    ["field_when", args.starts_on, () => day(args.starts_on!)],
    ["field_from", args.window_start, () => time(args.window_start!)],
    ["field_to", args.window_end, () => time(args.window_end!)],
    ["field_due", args.due_on, () => day(args.due_on!)],
    [
      "field_repeat",
      args.recurrence,
      () =>
        i18n.t(
          `mission:repeat_${(args.recurrence as Recurrence).type}` as const,
        ),
    ],
    ["field_ends", args.ends_on, () => day(args.ends_on!)],
    [
      "field_after",
      args.after,
      () => args.after!.map((id) => names.mission(id)).join(", ") || EMPTY,
    ],
    [
      "field_estimate",
      args.estimate_minutes,
      () => MINUTES.format(args.estimate_minutes!),
    ],
    ["field_notes", args.notes, () => args.notes! || EMPTY],
    ["field_chapter", args.chapter_id, () => names.chapter(args.chapter_id!)],
    [
      "field_optional",
      args.optional,
      () => i18n.t(args.optional ? "common:yes" : "common:no"),
    ],
    [
      "field_checklist",
      args.checklist,
      () => args.checklist!.join(", ") || EMPTY,
    ],
  ];
  return lines
    .filter(([, value]) => value !== undefined)
    .map(
      ([label, value, words]) =>
        `${i18n.t(`mission:${label}`)}: ${value === null ? EMPTY : words()}`,
    )
    .join(", ");
}
