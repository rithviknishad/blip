/**
 * What a plan does to the day, worked out by the engine before anything is
 * sent. Pure: the world and its clock come in as arguments. Packet 2C.
 */
import type { ValidCommand } from "@/commands";
import { deriveWorld } from "@/engine";
import { isOpenAt, nextOpening, occursOn, windowOn } from "@/engine/occurrence";
import { addDays, atTime, dateOf, timeOf } from "@/engine/time";
import type {
  DerivedStatus,
  DerivedWorld,
  EngineEvent,
  EngineMission,
  LocalDateTime,
} from "@/engine/types";
import { timeText } from "@/lib/dates";
import { dayText, endText, whenText } from "@/lib/format";
import type { MissionKind } from "@/types/mission/mission";
import type { World } from "@/world/types";
import i18n from "i18next";

export interface Effect {
  mission_id: string;
  title: string;
  kind: MissionKind;
  /** The window as text. The same as `after` when only the problem is new. */
  before: string;
  after: string;
  problem: "missed" | "closed" | "blocked" | null;
}

/** One state of the day: as it is, or as the plan makes it. */
interface Day {
  missions: ReadonlyMap<string, EngineMission>;
  derived: DerivedWorld;
}

/* The two days ---------------------------------------------------------- */

const VERBS: Partial<Record<DerivedStatus["status"], EngineEvent["verb"]>> = {
  active: "started",
  done: "completed",
  skipped: "skipped",
};

/** The world has no events, only what they led to. These lead to the same. */
function eventsOf({ missions, now }: World): EngineEvent[] {
  return missions.flatMap(({ id, derived }) => {
    const verb = VERBS[derived.status];
    if (!verb) return [];
    const { occurrence_date } = derived;
    const base = { mission: id, occurred_at: now, reverts: null };
    return [{ ...base, id: `known ${id}`, verb, occurrence_date }];
  });
}

/** The date a mission is about now, or else the next one. */
function dateFor(day: Day, id: string): string | null {
  const { occurrence_date, unlocks_at } = day.derived[id];
  return occurrence_date ?? (unlocks_at && dateOf(unlocks_at));
}

/** What the plan changes of one mission. */
interface Touched {
  /** Changed for good, and not only on single dates. */
  whole: boolean;
  dates: string[];
}

/** The day after the plan, and what it changes, in the order of the commands. */
function planned(commands: readonly ValidCommand[], world: World, today: Day) {
  const missions = new Map(today.missions);
  const events = eventsOf(world);
  const touched = new Map<string, Touched>();
  const skipped = new Set<string>();
  const touch = (id: string, { whole = false, dates = [] as string[] }) => {
    const old = touched.get(id);
    touched.set(id, {
      whole: whole || (old?.whole ?? false),
      dates: [...(old?.dates ?? []), ...dates],
    });
  };

  for (const { name, args } of commands) {
    if (name === "update_mission") {
      const { mission_id: id, place_id, ...given } = args;
      const mission = missions.get(id);
      if (!mission) continue;
      const place = place_id === undefined ? mission.place : place_id;
      missions.set(id, { ...mission, ...given, place });
      touch(id, { whole: true });
    } else if (name === "set_days") {
      const { mission_id: id, days } = args;
      const mission = missions.get(id);
      if (!mission) continue;
      const dates = days.map(({ date }) => date);
      const kept = mission.overrides.filter(
        ({ date }) => !dates.includes(date),
      );
      missions.set(id, { ...mission, overrides: [...kept, ...days] });
      touch(id, { dates });
    } else if (name === "skip") {
      const { mission_id: id } = args;
      const date = args.occurrence_date ?? today.derived[id]?.occurrence_date;
      if (!missions.has(id) || !date) continue;
      touch(id, { dates: [date] });
      skipped.add(`${id} ${date}`);
      events.push({
        // At the same moment, the larger ID counts.
        id: `plan ${id}`,
        verb: "skipped",
        mission: id,
        occurrence_date: date,
        occurred_at: world.now,
        reverts: null,
      });
    }
  }
  const derived = deriveWorld({
    missions: [...missions.values()],
    places: world.places,
    events,
    now: world.now,
    timezone: world.timezone,
  });
  return { after: { missions, derived }, touched, skipped };
}

/* Words ----------------------------------------------------------------- */

/** Whether the start is a time that was given, and not just midnight. */
function hasStart(mission: EngineMission, date: string) {
  const day =
    mission.recurrence.type === "once"
      ? undefined
      : mission.overrides.find((item) => item.date === date);
  return (day ?? mission).window_start !== null;
}

/**
 * "9:00 AM–1:00 PM", "Friday, 10:00 PM–1:00 AM", "Until 7:00 PM", "Any time". A
 * day is named once, and only when it is not today.
 */
function windowText(mission: EngineMission, date: string, now: LocalDateTime) {
  const { starts_at, ends_at } = windowOn(mission, date);
  const today = dateOf(now);
  const nextDay = addDays(date, 1);
  /** It is over within a day of its start. */
  const short =
    ends_at !== null && ends_at <= atTime(nextDay, timeOf(starts_at));
  /** It began on an earlier day and goes on, so its start says nothing more. */
  const goesOn = mission.recurrence.type === "once" && date < today && !short;

  if (hasStart(mission, date) && !goesOn) {
    const start = whenText(starts_at, now);
    if (ends_at === null) return start;
    const end = short ? timeText(timeOf(ends_at), "en") : endText(ends_at, now);
    return `${start}\u2013${end}`;
  }
  if (ends_at === null)
    return date > today
      ? dayText(starts_at, now)
      : i18n.t("mission:status_any_time");
  if (ends_at === atTime(addDays(today, 1), "00:00") && date <= today)
    return i18n.t("mission:status_any_time_today");
  if (short && ends_at.endsWith("T00:00")) return dayText(starts_at, now);
  if (date > today && !short)
    return `${dayText(starts_at, now)}\u2013${endText(ends_at, now)}`;
  return i18n.t("hud:until", { time: endText(ends_at, now) });
}

/* Problems -------------------------------------------------------------- */

/** Whether a mission that has to be settled first ends later than this one. */
function isBlocked(mission: EngineMission, date: string, day: Day) {
  const { ends_at } = windowOn(mission, date);
  if (ends_at === null) return false;
  return mission.after.some((id) => {
    const first = day.missions.get(id);
    if (!first) return false;
    const once = first.recurrence.type === "once";
    const on = once ? first.starts_on : date;
    if (!occursOn(first, on)) return false;
    const { status, occurrence_date } = day.derived[id];
    const settled = status === "done" || status === "skipped";
    if (settled && occurrence_date === on) return false;
    const window = windowOn(first, on);
    // The engine does not wait for a repeating one that starts after this ends.
    if (!once && window.starts_at >= ends_at) return false;
    return (window.ends_at ?? window.starts_at) > ends_at;
  });
}

function problemOf(
  mission: EngineMission,
  date: string,
  day: Day,
  { local_now: now, places }: World,
): Effect["problem"] {
  const { starts_at, ends_at } = windowOn(mission, date);
  if (ends_at !== null && ends_at <= now) return "missed";

  const place = places.find(({ id }) => id === mission.place) ?? null;
  // What is left of the window.
  const from = starts_at < now ? now : starts_at;
  if (place && !isOpenAt(place, from)) {
    const opens = nextOpening(place, from);
    // Without an end, a repeating one has until midnight, and any other for ever.
    const until =
      ends_at ??
      (mission.recurrence.type === "once"
        ? null
        : atTime(addDays(date, 1), "00:00"));
    if (opens === null || (until !== null && opens >= until)) return "closed";
  }
  return isBlocked(mission, date, day) ? "blocked" : null;
}

/* ----------------------------------------------------------------------- */

/**
 * One entry for each window that the commands change, in their order. A mission
 * that they do not change comes last, and only when the plan is in its way.
 */
export function effectsOf(
  commands: readonly ValidCommand[],
  world: World,
): Effect[] {
  const now = world.local_now;
  const before: Day = {
    missions: new Map(world.missions.map((mission) => [mission.id, mission])),
    derived: Object.fromEntries(
      world.missions.map(({ id, derived }) => [id, derived]),
    ),
  };
  const { after, touched, skipped } = planned(commands, world, before);

  const text = (day: Day, id: string, date: string | null) => {
    const mission = day.missions.get(id)!;
    if (date === null) return i18n.t("mission:status_nothing");
    if (day === after && skipped.has(`${id} ${date}`))
      return i18n.t("mission:status_skipped");
    if (!occursOn(mission, date)) return i18n.t("mission:roster_day_off");
    return windowText(mission, date, now);
  };
  const problem = (day: Day, id: string, date: string | null) => {
    const mission = day.missions.get(id)!;
    if (date === null || !occursOn(mission, date)) return null;
    if (day === after && skipped.has(`${id} ${date}`)) return null;
    return problemOf(mission, date, day, world);
  };

  const effects: Effect[] = [];
  const looked = new Set<string>();
  const look = (id: string, from: string | null, to: string | null) => {
    if (looked.has(`${id} ${to}`)) return;
    looked.add(`${id} ${to}`);
    const { title, kind } = after.missions.get(id)!;
    const entry = {
      mission_id: id,
      title,
      kind,
      before: text(before, id, from),
      after: text(after, id, to),
      problem: problem(after, id, to),
    };
    const isNew =
      entry.problem === "blocked" && problem(before, id, from) !== "blocked";
    if (entry.before !== entry.after || isNew) effects.push(entry);
  };

  for (const [id, { whole, dates }] of touched) {
    if (whole) look(id, dateFor(before, id), dateFor(after, id));
    for (const date of dates) look(id, date, date);
  }
  // Missions that wait for a changed one: the plan may be in their way.
  for (const { id } of world.missions) {
    const mission = after.missions.get(id)!;
    for (const first of mission.after) {
      const change = touched.get(first);
      if (!change) continue;
      for (const date of [dateFor(after, id), ...change.dates])
        if (date !== null && occursOn(mission, date)) look(id, date, date);
    }
  }
  return effects;
}

/** How many missions get another time. The others only get a new problem. */
export function countChanged(effects: readonly Effect[]) {
  return new Set(
    effects
      .filter(({ before, after }) => before !== after)
      .map(({ mission_id }) => mission_id),
  ).size;
}
