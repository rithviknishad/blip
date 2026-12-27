import type { AlertKind, AlertMessage } from "@/alerts/types";
import { addDays, dateOf, timeOf } from "@/engine/time";
import { timeText } from "@/lib/dates";

/** `notice` in `public/locale/en/alerts.json`. */
export type NoticeTexts = Record<
  AlertKind | "overdue_day" | "overdue_day_time" | "test" | "done",
  string
>;

const weekday = (date: string) =>
  new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "UTC" }).format(
    new Date(`${date}T00:00Z`),
  );

/**
 * The one line under the title. It names a time and never "in 15 minutes", so it is
 * still true when somebody reads it later. `today` is `YYYY-MM-DD`.
 */
export function alertLine(
  { kind, about }: AlertMessage,
  texts: NoticeTexts,
  today: string,
): string {
  const fill = (text: string, date = dateOf(about)) =>
    text
      .replace("{{day}}", () => weekday(date))
      .replace("{{time}}", () => timeText(timeOf(about), "en"));
  if (kind !== "overdue") return fill(texts[kind] ?? "");
  // An end at midnight belongs to the day before.
  if (timeOf(about) === "00:00")
    return fill(texts.overdue_day, addDays(dateOf(about), -1));
  return fill(dateOf(about) === today ? texts.overdue : texts.overdue_day_time);
}
