/**
 * Which dates a mission occurs on, when each occurrence's window is, and when a
 * place is open. Pure: every time comes in as an argument.
 */
import {
  addDays,
  atTime,
  dateOf,
  daysBetween,
  daysInMonth,
  isoWeekday,
  mondayOf,
  monthsBetween,
} from "@/engine/time";
import type { EngineMission, EnginePlace, LocalDateTime } from "@/engine/types";
import type { OpeningRule } from "@/types/place/place";

export interface OccurrenceWindow {
  starts_at: LocalDateTime;
  /** Null when the window has no end. */
  ends_at: LocalDateTime | null;
  /** True when the window ends on the day after it starts. */
  crosses: boolean;
}

/** Only a `once` mission has a deadline. Null when it has neither a due date nor an end. */
export function deadlineOf(mission: EngineMission): LocalDateTime | null {
  if (mission.due_on === null && mission.window_end === null) return null;
  const base = mission.due_on ?? mission.starts_on;
  if (mission.window_end === null) return atTime(addDays(base, 1), "00:00");
  const crosses = crossesMidnight(mission.window_start, mission.window_end);
  return atTime(addDays(base, crosses ? 1 : 0), mission.window_end);
}

function crossesMidnight(start: string | null, end: string | null): boolean {
  return end !== null && end <= (start ?? "00:00");
}

/** The override for a date, if the mission has one. */
function overrideOn(mission: EngineMission, date: string) {
  return mission.overrides.find((day) => day.date === date) ?? null;
}

/**
 * Whether the mission occurs on `date` (`YYYY-MM-DD`). An override decides its
 * own date, even outside the pattern's dates. A `once` mission ignores overrides.
 */
export function occursOn(mission: EngineMission, date: string): boolean {
  const { recurrence } = mission;
  if (recurrence.type === "once") return date === mission.starts_on;

  const override = overrideOn(mission, date);
  if (override) return !override.cancelled;
  if (recurrence.type === "roster") return false;

  if (date < mission.starts_on) return false;
  if (mission.ends_on !== null && date > mission.ends_on) return false;

  switch (recurrence.type) {
    case "daily":
      return daysBetween(mission.starts_on, date) % recurrence.every === 0;
    case "weekly": {
      if (!recurrence.days.includes(isoWeekday(date))) return false;
      const weeks =
        daysBetween(mondayOf(mission.starts_on), mondayOf(date)) / 7;
      return weeks % recurrence.every === 0;
    }
    case "monthly": {
      if (monthsBetween(mission.starts_on, date) % recurrence.every !== 0)
        return false;
      // A day that is missing from a short month falls on its last day.
      const day = Number(date.slice(8, 10));
      const last = daysInMonth(date);
      return day === Math.min(recurrence.day_of_month, last);
    }
  }
}

/**
 * The window of the occurrence on `date`. For a `once` mission the end is its
 * deadline, and `date` is its start date.
 */
export function windowOn(
  mission: EngineMission,
  date: string,
): OccurrenceWindow {
  if (mission.recurrence.type === "once") {
    const start = mission.window_start ?? "00:00";
    return {
      starts_at: atTime(mission.starts_on, start),
      ends_at: deadlineOf(mission),
      crosses: crossesMidnight(mission.window_start, mission.window_end),
    };
  }

  const override = overrideOn(mission, date);
  const start = override
    ? (override.window_start ?? "00:00")
    : (mission.window_start ?? "00:00");
  const end = override ? override.window_end : mission.window_end;
  const crosses = crossesMidnight(start, end);
  return {
    starts_at: atTime(date, start),
    ends_at: end === null ? null : atTime(addDays(date, crosses ? 1 : 0), end),
    crosses,
  };
}

/** How far ahead the next occurrence is looked for. */
const DAYS_AHEAD = 400;

/** The first date after `date` on which the mission occurs, or null. */
export function nextDateAfter(
  mission: EngineMission,
  date: string,
): string | null {
  for (let offset = 1; offset <= DAYS_AHEAD; offset++) {
    const day = addDays(date, offset);
    if (occursOn(mission, day)) return day;
  }
  return null;
}

/** The interval of one opening rule on `day`, `[start, end)`. */
function openingOn(rule: OpeningRule, day: string) {
  const end = rule.close <= rule.open ? addDays(day, 1) : day;
  return { start: atTime(day, rule.open), end: atTime(end, rule.close) };
}

/**
 * Whether the place is open at `at`. No place, or no rules, means open. A rule
 * of the day before can still be open now, if it closes after midnight.
 */
export function isOpenAt(
  place: EnginePlace | null,
  at: LocalDateTime,
): boolean {
  if (!place || place.opening_rules.length === 0) return true;
  const today = dateOf(at);
  return [addDays(today, -1), today].some((day) =>
    place.opening_rules.some((rule) => {
      if (!rule.days.includes(isoWeekday(day))) return false;
      const { start, end } = openingOn(rule, day);
      return start <= at && at < end;
    }),
  );
}

/**
 * The next moment after `after` that the place opens, looking 7 days ahead.
 * Null when it does not open in that time.
 */
export function nextOpening(
  place: EnginePlace,
  after: LocalDateTime,
): LocalDateTime | null {
  const first = dateOf(after);
  let next: LocalDateTime | null = null;
  for (let offset = 0; offset <= 7; offset++) {
    const day = addDays(first, offset);
    for (const rule of place.opening_rules) {
      if (!rule.days.includes(isoWeekday(day))) continue;
      const start = atTime(day, rule.open);
      if (start > after && (next === null || start < next)) next = start;
    }
  }
  return next;
}
