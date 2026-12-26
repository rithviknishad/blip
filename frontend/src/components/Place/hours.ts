import { timeText } from "@/lib/dates";
import type { IsoWeekday, OpeningRule } from "@/types/place/place";
import { useTranslation } from "react-i18next";

export const WEEKDAYS: readonly IsoWeekday[] = [1, 2, 3, 4, 5, 6, 7];

/** The weekday in the user's language. 1 January 2024 was a Monday. */
export function weekdayName(
  day: IsoWeekday,
  language: string,
  style: "narrow" | "short" | "long",
) {
  return new Intl.DateTimeFormat(language, {
    weekday: style,
    timeZone: "UTC",
  }).format(Date.UTC(2024, 0, day));
}

/** "Mon–Fri, Sun": runs of three or more days are joined. */
export function daysText(days: readonly IsoWeekday[], language: string) {
  const name = (day: IsoWeekday) => weekdayName(day, language, "short");
  const sorted = [...days].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let start = 0; start < sorted.length;) {
    let end = start;
    while (sorted[end + 1] === sorted[end] + 1) end++;
    if (end - start >= 2) {
      parts.push(`${name(sorted[start])}\u2013${name(sorted[end])}`);
    } else {
      parts.push(...sorted.slice(start, end + 1).map(name));
    }
    start = end + 1;
  }
  return parts.join(", ");
}

type TimeSpan = Pick<OpeningRule, "open" | "close">;

/** The rule for windows that cross midnight, the same as in the engine. */
export function closesNextDay({ open, close }: TimeSpan) {
  return close <= open;
}

export function isAllDay({ open, close }: TimeSpan) {
  return open === "00:00" && close === "00:00";
}

/** Says a rule in words: days "Mon–Fri", times "10:00 AM–6:00 PM". */
export function useHoursText() {
  const { t, i18n } = useTranslation("place");
  const { language } = i18n;
  return (rule: OpeningRule) => {
    const close = timeText(rule.close, language);
    const end = closesNextDay(rule)
      ? t("hours_next_day_short", { time: close })
      : close;
    return {
      days: daysText(rule.days, language),
      times: isAllDay(rule)
        ? t("hours_all_day")
        : `${timeText(rule.open, language)}\u2013${end}`,
    };
  };
}
