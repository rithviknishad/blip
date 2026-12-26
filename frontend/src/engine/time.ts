/**
 * Wall-clock helpers for the engine. Local times are text, `YYYY-MM-DDTHH:MM`,
 * and compare as text. Dates are `YYYY-MM-DD` and are worked on in UTC, so a
 * clock change cannot move a day.
 */
import type { LocalDateTime } from "@/engine/types";
import type { IsoWeekday } from "@/types/place/place";

const DAY_MS = 86_400_000;

/** The wall clock of an instant in a timezone, `YYYY-MM-DDTHH:MM`. */
export function localDateTime(now: string, timezone: string): LocalDateTime {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(now));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year").padStart(4, "0")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** The date part of a local time. */
export function dateOf(at: LocalDateTime): string {
  return at.slice(0, 10);
}

/** The time part of a local time, `HH:MM`. */
export function timeOf(at: LocalDateTime): string {
  return at.slice(11, 16);
}

/** Joins a date and an `HH:MM` time. */
export function atTime(date: string, time: string): LocalDateTime {
  return `${date}T${time}`;
}

const utc = (date: string) => {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
};

/** The date that is `days` after `date`. Negative goes back. */
export function addDays(date: string, days: number): string {
  return new Date(utc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** 1 is Monday, 7 is Sunday. */
export function isoWeekday(date: string): IsoWeekday {
  const day = new Date(utc(date)).getUTCDay();
  return (day === 0 ? 7 : day) as IsoWeekday;
}

/** Whole days from `from` to `to`. Negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

/** The Monday of the week that holds `date`. */
export function mondayOf(date: string): string {
  return addDays(date, 1 - isoWeekday(date));
}

/** How many days the month of `date` has. */
export function daysInMonth(date: string): number {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Whole calendar months from the month of `from` to the month of `to`. */
export function monthsBetween(from: string, to: string): number {
  const [fromYear, fromMonth] = from.split("-").map(Number);
  const [toYear, toMonth] = to.split("-").map(Number);
  return (toYear - fromYear) * 12 + (toMonth - fromMonth);
}
