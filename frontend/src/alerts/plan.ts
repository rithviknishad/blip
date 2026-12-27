/**
 * Which alerts the next days need. Pure, and the only place that decides it: the
 * app and the MCP server both send what this gives, and the server only keeps the
 * time (ADR 0028).
 *
 * An alert says what the engine will say at that moment, if nothing changes until
 * then. So a change of the day means a new plan. One thing is told although the
 * engine may disagree: a main mission starts at its time, also while it waits for
 * another one. That one is often only a tap on "Done" that I forgot.
 */
import type { Alert, AlertKind, AlertRules } from "@/alerts/types";
import { deriveWorld } from "@/engine";
import { occursOn, windowOn } from "@/engine/occurrence";
import { addDays, atTime, dateOf, localDateTime, timeOf } from "@/engine/time";
import type {
  DerivedStatus,
  EngineEvent,
  EngineMission,
  EnginePlace,
  LocalDateTime,
} from "@/engine/types";

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const DAYS_AHEAD = 7;
const MOST = 60;
/** With this much time left or more, a mission that opens can wait until I look. */
const SHORT_MS = 2 * 60 * MINUTE_MS;
/**
 * A plan leaves at most once a minute. So one that was due a moment ago may be new
 * to the server, which never sends the same one twice.
 */
const JUST_NOW_MS = 2 * MINUTE_MS;

/** What the engine needs: the app's `World`, with the events. */
export interface AlertWorld {
  /** ISO 8601. */
  now: string;
  timezone: string;
  missions: readonly EngineMission[];
  places: readonly EnginePlace[];
  events: readonly EngineEvent[];
}

/** An alert whose time is still a number. */
interface Draft {
  mission: EngineMission;
  date: string;
  kind: AlertKind;
  at: number;
  about: LocalDateTime;
}

const iso = (ms: number) => new Date(ms).toISOString();

/**
 * The first instant at which the user's clock shows `local`. When the clock goes
 * forward over it, that is the moment of the jump.
 */
export function instantOf(local: LocalDateTime, timezone: string): number {
  const wall = Date.parse(`${local}:00Z`);
  const shownAt = (ms: number) =>
    Date.parse(`${localDateTime(iso(ms), timezone)}:00Z`);
  // How far the clock was ahead of UTC a day before, and a day after.
  const offsets = [wall - DAY_MS, wall + DAY_MS].map((ms) => shownAt(ms) - ms);
  const early = wall - Math.max(...offsets);
  const late = wall - Math.min(...offsets);
  if (early === late || shownAt(early) === wall) return early;
  let [before, after] = [early, late];
  while (after - before > MINUTE_MS) {
    const middle =
      before + Math.floor((after - before) / 2 / MINUTE_MS) * MINUTE_MS;
    if (shownAt(middle) < wall) before = middle;
    else after = middle;
  }
  return after;
}

/** Whether a time of day, `HH:MM`, is in the quiet hours. */
function isQuiet(time: string, { quiet_from, quiet_to }: AlertRules) {
  if (quiet_from <= quiet_to) return quiet_from <= time && time < quiet_to;
  return time >= quiet_from || time < quiet_to;
}

export function planOf(world: AlertWorld, rules: AlertRules): Alert[] {
  const { places, events, timezone } = world;
  const now = Date.parse(world.now);
  const end = now + DAYS_AHEAD * DAY_MS;
  const today = dateOf(localDateTime(world.now, timezone));
  const byId = new Map(world.missions.map((mission) => [mission.id, mission]));
  const instant = (local: LocalDateTime) => instantOf(local, timezone);

  const before = (mission: EngineMission) =>
    mission.after.flatMap((id) => byId.get(id) ?? []);

  function statusAt(mission: EngineMission, ms: number, known = events) {
    // With everything that it waits for, near and far.
    const chain = new Set([mission]);
    for (const link of chain) before(link).forEach((other) => chain.add(other));
    return deriveWorld({
      missions: [...chain],
      places,
      events: known,
      now: iso(ms),
      timezone,
    })[mission.id];
  }

  /**
   * When time alone can unlock a mission, on a date and at the midnight after it:
   * only when the turn of one that repeats ends, at its end or with its day.
   */
  function turnEnds(mission: EngineMission, date: string): number[] {
    const ends = before(mission)
      .filter(({ recurrence }) => recurrence.type !== "once")
      .flatMap((other) =>
        [addDays(date, -1), date]
          .filter((day) => occursOn(other, day))
          .flatMap((day) => windowOn(other, day).ends_at ?? []),
      );
    return [...ends, atTime(addDays(date, 1), "00:00")]
      .map(instant)
      .sort((a, b) => a - b);
  }

  /** The dates whose turn can have an alert in the coming days. */
  function turnsOf(mission: EngineMission) {
    if (mission.recurrence.type === "once") return [mission.starts_on];
    // From yesterday, whose turn can end today, to the night after the last day.
    return Array.from({ length: DAYS_AHEAD + 3 }, (_, index) =>
      addDays(today, index - 1),
    ).filter((date) => occursOn(mission, date));
  }

  /** Before a main mission with a time starts. */
  function start(mission: EngineMission, date: string): Draft[] {
    const { window_start } =
      mission.overrides.find((day) => day.date === date) ?? mission;
    if (mission.kind !== "main" || window_start === null) return [];
    const about = windowOn(mission, date).starts_at;
    const starts = instant(about);
    const alone = { ...mission, after: [] };
    const { status, occurrence_date } = statusAt(alone, starts);
    if (status !== "available" || occurrence_date !== date) return [];
    const at = starts - rules.minutes_before * MINUTE_MS;
    return [{ mission, date, kind: "starts", at, about }];
  }

  /** When a mission that waited opens, and does not stay open for long. */
  function opening(mission: EngineMission, date: string): Draft[] {
    const { starts_at, ends_at } = windowOn(mission, date);
    if (mission.after.length === 0 || ends_at === null) return [];
    const [opens, closes] = [instant(starts_at), instant(ends_at)];
    const isShort = (ms: number) =>
      ms >= opens && ms < closes && closes - ms < SHORT_MS;
    const draft = (at: number): Draft[] => [
      { mission, date, kind: "opens", at, about: ends_at },
    ];

    const last = dateOf(ends_at);
    const byTime = [addDays(last, -1), last]
      .flatMap((day) => turnEnds(mission, day))
      .filter(isShort)
      .find((ms) =>
        unlocks(date, statusAt(mission, ms - MINUTE_MS), statusAt(mission, ms)),
      );
    if (byTime !== undefined) return draft(byTime);

    // Or somebody has just finished what it waited for.
    const older = events.filter(
      ({ occurred_at }) => Date.parse(occurred_at) <= now - JUST_NOW_MS,
    );
    const justNow =
      isShort(now) &&
      older.length < events.length &&
      unlocks(date, statusAt(mission, now, older), statusAt(mission, now));
    return justNow ? draft(now) : [];
  }

  /**
   * When a main mission becomes overdue: at its deadline, or later when its place
   * is closed or a mission that repeats is in the way.
   */
  function overdue(mission: EngineMission, date: string): Draft[] {
    const about = windowOn(mission, date).ends_at;
    if (mission.kind !== "main" || about === null) return [];
    let at: number | undefined = instant(about);
    while (at !== undefined && at < end) {
      const { status, reason, unlocks_at } = statusAt(mission, at);
      if (status === "overdue")
        return [{ mission, date, kind: "overdue", at, about }];
      if (reason === null) return []; // finished, or on the way
      const from: number = at;
      at = unlocks_at
        ? instant(unlocks_at)
        : turnEnds(mission, dateOf(localDateTime(iso(from), timezone))).find(
            (ms) => ms > from,
          );
    }
    return [];
  }

  /**
   * In the quiet hours only a mission is told that starts in them, or in the
   * minute in which they end. Anything else waits until then, if it is still true.
   */
  function afterQuiet(draft: Draft): Draft[] {
    const local = localDateTime(iso(draft.at), timezone);
    if (!isQuiet(timeOf(local), rules)) return [draft];
    const { kind, about } = draft;
    const { quiet_to } = rules;
    const time = timeOf(about);
    if (kind === "starts" && (isQuiet(time, rules) || time === quiet_to))
      return [draft];
    const day = addDays(dateOf(local), timeOf(local) < quiet_to ? 0 : 1);
    const at = instant(atTime(day, quiet_to));
    return kind === "overdue" || at < instant(about) ? [{ ...draft, at }] : [];
  }

  const told = new Set<string>();
  return world.missions
    .flatMap((mission) =>
      turnsOf(mission).flatMap((date) => [
        ...start(mission, date),
        ...opening(mission, date),
        ...overdue(mission, date),
      ]),
    )
    .flatMap(afterQuiet)
    .filter(({ at }) => at > now - JUST_NOW_MS && at < end)
    .sort((a, b) => a.at - b.at)
    .filter(({ mission, kind, about }) => {
      const key = `${mission.id} ${kind} ${dateOf(about)}`;
      return !told.has(key) && told.add(key);
    })
    .slice(0, MOST)
    .map(({ mission, date, kind, at, about }) => ({
      mission_id: mission.id,
      occurrence_date: date,
      kind,
      at: iso(at),
      about,
    }));
}

/** Whether another mission was in the way before, and this turn is open after. */
function unlocks(date: string, before: DerivedStatus, after: DerivedStatus) {
  return (
    before.reason === "waiting_for" &&
    after.status === "available" &&
    after.occurrence_date === date
  );
}
