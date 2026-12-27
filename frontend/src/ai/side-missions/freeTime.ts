/**
 * How much time there is before a mission needs me. Pure, and worked out from
 * the engine's status alone.
 */
import { lastChance } from "@/ai/side-missions/hours";
import type { LocalDateTime } from "@/engine/types";
import type { World, WorldMission } from "@/world/types";

/** From here on, Blip may offer something by itself. */
const ENOUGH_MINUTES = 45;
/** Nobody is asked to go out at night. The same hours as for alerts. */
const DAY_STARTS = "07:00";
const DAY_ENDS = "22:00";
/** How long a mission takes when nobody said. */
const USUAL_MINUTES = 30;
/** What "I have some time" means, and the least that is worth going out for. */
const SOME_TIME = 60;
const LEAST_MINUTES = 20;

export interface FreeTime {
  minutes: number;
  until: LocalDateTime;
}

const MINUTE_MS = 60_000;
/** Wall-clock times of one zone are read as UTC, so that only the clock counts. */
const read = (local: LocalDateTime) => Date.parse(`${local.slice(0, 16)}:00Z`);

export const minutesBetween = (from: LocalDateTime, to: LocalDateTime) =>
  Math.round((read(to) - read(from)) / MINUTE_MS);

export const plusMinutes = (
  local: LocalDateTime,
  minutes: number,
): LocalDateTime =>
  new Date(read(local) + minutes * MINUTE_MS).toISOString().slice(0, 16);

/** It has no time of its own: it may be done at any time of its day. */
const isAnyTime = (local: LocalDateTime) => local.endsWith("T00:00");

/** Roughly, for the way to a mission: on foot, or by car when that is faster. */
const wayMinutes = (metres: number | null) =>
  metres === null ? 0 : Math.ceil(Math.min(metres / 60, 15 + metres / 400));

/** When this mission needs me, or null when it can wait. */
function neededAt(
  { derived, estimate_minutes, place_read }: WorldMission,
  now: LocalDateTime,
): LocalDateTime | null {
  const { status, starts_at, ends_at, unlocks_at } = derived;
  switch (status) {
    // A locked one may open at its start, if what it waits for is done by then.
    case "locked":
    case "upcoming":
    case "dormant":
      return unlocks_at ?? starts_at;
    case "available": {
      if (ends_at === null) return null;
      // The last moment to begin it.
      const minutes = estimate_minutes ?? USUAL_MINUTES;
      return plusMinutes(lastChance(place_read, now, ends_at), -minutes);
    }
    default:
      return null;
  }
}

/** When I have to leave for the next mission. Now, when it is past that. */
function nextNeed({ missions, local_now: now }: World): LocalDateTime | null {
  let next: LocalDateTime | null = null;
  for (const mission of missions) {
    const at = neededAt(mission, now);
    if (at === null || isAnyTime(at)) continue;
    const isOpen = mission.derived.status === "available";
    // The start of one that still waits for another has passed: the other counts.
    if (at <= now && !isOpen) continue;
    const leave = plusMinutes(at, -wayMinutes(mission.distance_m));
    const need = leave < now ? now : leave;
    if (next === null || need < next) next = need;
  }
  return next;
}

/** Something is to be done now: it is under way, late, or its hour has begun. */
const isBusy = ({ kind, derived: { status, starts_at } }: WorldMission) =>
  status === "active" ||
  status === "overdue" ||
  (status === "available" &&
    kind === "main" &&
    starts_at !== null &&
    !isAnyTime(starts_at));

/** Time enough to offer something that nobody asked for, or null. */
export function freeTime(world: World): FreeTime | null {
  const now = world.local_now;
  const time = now.slice(11);
  if (time < DAY_STARTS || time >= DAY_ENDS || world.missions.some(isBusy))
    return null;
  const night = `${now.slice(0, 10)}T${DAY_ENDS}`;
  const next = nextNeed(world);
  const until = next !== null && next < night ? next : night;
  const minutes = minutesBetween(now, until);
  return minutes < ENOUGH_MINUTES ? null : { minutes, until };
}

/**
 * The time that they say they have. A mission that needs them earlier ends it.
 * `said` is 0 when they did not say how long. Null when nothing fits any more.
 */
export function timeSaid(world: World, said: number): FreeTime | null {
  const next = nextNeed(world);
  const left = next ? minutesBetween(world.local_now, next) : Infinity;
  const minutes = Math.min(said || SOME_TIME, left);
  if (minutes < LEAST_MINUTES) return null;
  return { minutes, until: plusMinutes(world.local_now, minutes) };
}
