/** How distances and moments are written on screen (docs/design/README.md). */
import type { LocalDateTime } from "@/engine/types";
import { timeText } from "@/lib/dates";

const unit = (unit: "meter" | "kilometer", digits: number) =>
  new Intl.NumberFormat("en", {
    style: "unit",
    unit,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const METRES = unit("meter", 0);
const KILOMETRES = unit("kilometer", 1);

/** "700 m", then "1.2 km". */
export function distanceText(metres: number) {
  const tens = Math.round(metres / 10) * 10;
  return tens < 1000 ? METRES.format(tens) : KILOMETRES.format(metres / 1000);
}

/** The distance as the AI may see it: "about 700 m", then "about 2 km". */
export function roughDistance(metres: number) {
  return metres < 950
    ? `about ${Math.max(100, Math.round(metres / 100) * 100)} m`
    : `about ${Math.round(metres / 1000)} km`;
}

const dayNumber = (local: LocalDateTime) =>
  Date.parse(`${local.slice(0, 10)}T00:00:00Z`) / 86_400_000;
const utc = (local: LocalDateTime) => new Date(`${local.slice(0, 10)}T00:00Z`);

/** "today", "tomorrow", "Friday", then "5 January". */
export function dayText(local: LocalDateTime, now: LocalDateTime) {
  const days = dayNumber(local) - dayNumber(now);
  if (Math.abs(days) <= 1)
    return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(
      days,
      "day",
    );
  return new Intl.DateTimeFormat(
    "en-GB",
    Math.abs(days) < 7
      ? { weekday: "long", timeZone: "UTC" }
      : { day: "numeric", month: "long", timeZone: "UTC" },
  ).format(utc(local));
}

/**
 * The end of something. Midnight belongs to the day before, so "2026-12-29T00:00"
 * is "Monday" and not "Tuesday, 12:00 AM".
 */
export function endText(local: LocalDateTime, now: LocalDateTime) {
  if (!local.endsWith("T00:00")) return whenText(local, now);
  const dayBefore = new Date(utc(local).getTime() - 86_400_000);
  return dayText(dayBefore.toISOString().slice(0, 16), now);
}

/** Whether it ends with this day, so that any time today will do. */
export const isAnyTimeToday = (end: LocalDateTime, now: LocalDateTime) =>
  end.endsWith("T00:00") && endText(end, now) === dayText(now, now);

/** "6:40 AM" today, or else "tomorrow, 10:00 AM". */
export function whenText(local: LocalDateTime, now: LocalDateTime) {
  const time = timeText(local.slice(11), "en");
  return local.slice(0, 10) === now.slice(0, 10)
    ? time
    : `${dayText(local, now)}, ${time}`;
}

/** "28–30 December", or "28 December" for one day or for a start alone. */
export function daysText(from: string, to: string | null) {
  const days = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  });
  return days.formatRange(utc(from), utc(to ?? from));
}
