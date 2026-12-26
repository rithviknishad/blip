/**
 * Points, level, streak and counts, worked out from what was finished. None of
 * it is stored (ADR 0008). Pure: the day and the timezone are arguments.
 */
import { occursOn } from "@/engine/occurrence";
import { addDays, mondayOf } from "@/engine/time";
import type { EngineEvent, EngineMission } from "@/engine/types";
import type { EventRead } from "@/types/event/event";
import type { MissionKind } from "@/types/mission/mission";

export const POINTS: Record<MissionKind, number> = {
  main: 30,
  exploration: 20,
  chore: 10,
};

/** The first level takes this many points, and each one after it this many more. */
const LEVEL_STEP = 100;

/** How many points a level takes, from its start to the next one. */
export const pointsIn = (level: number) => level * LEVEL_STEP;

/** A mission that was finished, on one of its dates. */
export type Completion = Pick<
  EventRead,
  "id" | "command_id" | "mission" | "occurrence_date" | "occurred_at"
> & {
  /** Of the mission, which may be deleted by now. */
  kind: MissionKind;
};

/** The user's day, and the timezone that says when a day ends. */
export interface Today {
  /** `YYYY-MM-DD`. */
  date: string;
  timezone: string;
}

export interface Progress {
  points: number;
  /** From 1. */
  level: number;
  /** Points since this level began, out of `pointsIn(level)`. */
  into_level: number;
  /** Days in a row on which something was finished, until now. */
  streak: number;
  best_streak: number;
  done_today: number;
  /** Since Monday. */
  done_week: number;
  /** What `done_week` is made of. */
  by_kind: Record<MissionKind, number>;
}

/**
 * All completions that count: the saved history, and what has happened on this
 * device since, sent or not. `events` are those of the last weeks.
 */
export function completionsOf(
  history: readonly Completion[],
  events: readonly EventRead[],
  missions: readonly EngineMission[],
): Completion[] {
  const undone = new Set(events.map(({ reverts }) => reverts));
  const known = new Set(history.map(({ command_id }) => command_id));
  const kinds = new Map(missions.map(({ id, kind }) => [id, kind]));
  const since = events
    .filter(
      ({ verb, command_id }) => verb === "completed" && !known.has(command_id),
    )
    .map((event) => ({
      ...event,
      // Finished and deleted before the server could say what it was.
      kind: kinds.get(event.mission ?? "") ?? "chore",
    }));
  return [...history, ...since].filter(({ id }) => !undone.has(id));
}

/** Missions that still ask for something. A skipped errand does not. */
export function askingMissions(
  missions: readonly EngineMission[],
  events: readonly EngineEvent[],
): EngineMission[] {
  const undone = new Set(events.map(({ reverts }) => reverts));
  const skipped = new Set(
    events
      .filter(({ id, verb }) => verb === "skipped" && !undone.has(id))
      .map(({ mission }) => mission),
  );
  return missions.filter(
    ({ id, recurrence }) => recurrence.type !== "once" || !skipped.has(id),
  );
}

/** The user's date of an instant. One formatter, because making one is slow. */
function dayReader(timezone: string) {
  // Swedish writes a date as YYYY-MM-DD.
  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return (instant: string) => format.format(new Date(instant));
}

function levelOf(points: number) {
  let level = 1;
  let into_level = points;
  while (into_level >= pointsIn(level)) {
    into_level -= pointsIn(level);
    level++;
  }
  return { level, into_level };
}

export function progressOf(
  completions: readonly Completion[],
  missions: readonly EngineMission[],
  today: Today,
): Progress {
  const dayOf = dayReader(today.timezone);
  const monday = mondayOf(today.date);
  const days = new Set<string>();
  /** The dates of each mission that were finished, and the day of the last one. */
  const finished = new Map<
    string | null,
    { dates: Set<string | null>; last: string }
  >();
  const by_kind: Progress["by_kind"] = { main: 0, exploration: 0, chore: 0 };
  let points = 0;
  let done_today = 0;
  let first = today.date;

  for (const { mission, kind, occurrence_date, occurred_at } of completions) {
    const day = dayOf(occurred_at);
    const own = finished.get(mission) ?? { dates: new Set(), last: day };
    // Told twice, such as by two devices: it was finished once.
    if (own.dates.has(occurrence_date)) continue;
    own.dates.add(occurrence_date);
    if (day > own.last) own.last = day;
    finished.set(mission, own);
    points += POINTS[kind];
    days.add(day);
    if (day < first) first = day;
    if (day === today.date) done_today++;
    if (day >= monday) by_kind[kind]++;
  }

  /** Whether a mission was due or open on a day, and was left undone. */
  const leftUndone = (day: string) =>
    missions.some((mission) => {
      const own = finished.get(mission.id);
      if (mission.recurrence.type === "once")
        return mission.starts_on <= day && !(own && own.last <= day);
      // One that ends after midnight may be finished on the next day.
      return occursOn(mission, day) && !own?.dates.has(day);
    });

  let streak = 0;
  let best_streak = 0;
  for (let day = first; day <= today.date; day = addDays(day, 1)) {
    if (days.has(day)) best_streak = Math.max(best_streak, ++streak);
    // Today is not over yet.
    else if (day !== today.date && streak > 0 && leftUndone(day)) streak = 0;
  }

  return {
    points,
    ...levelOf(points),
    streak,
    best_streak,
    done_today,
    done_week: by_kind.main + by_kind.exploration + by_kind.chore,
    by_kind,
  };
}
