/**
 * Decides from single positions when the user has arrived at a place, and when
 * they have left it. Pure: no clock, no device, nothing is kept outside `state`.
 * It rather notices an arrival late than one that never happened.
 */
import { metresBetween } from "@/lib/geo";
import type { DevicePosition } from "@/lib/geolocation";
import type { Coordinates } from "@/types/place/place";

/** One position, and when the device took it, in milliseconds. */
export interface Fix extends DevicePosition {
  at: number;
}

/** A mission whose place is worth watching now, for one of its turns. */
export interface Target extends Coordinates {
  /** Mission ID. */
  id: string;
  occurrence_date: string;
  arrival_radius_m: number;
  /** This turn has an arrival in the events already, and gets no second one. */
  recorded: boolean;
}

/** A rougher position counts only for a place that is larger than this. */
export const GOOD_ACCURACY_M = 60;
/** An older position says nothing: not where I am, nor how fast I got there. */
export const FRESH_MS = 30_000;
export const STAY_MS = 20_000;
/** So many in a row are needed, to arrive and to leave. */
const IN_A_ROW = 3;
const LEAVING = 1.5;
const FASTEST_M_PER_S = 70;

/** What the positions so far say about one target. */
interface Visit {
  phase: "away" | "here" | "left";
  /** Positions inside in a row, and when the first of them was. */
  inside: number;
  since: number;
  /** Positions well outside in a row. */
  outside: number;
  /** When the newest position that counted was. */
  at: number;
}

export interface ArrivalState {
  /** When the newest position was. */
  at: number;
  /** The newest good position, to measure a jump from. */
  last: Fix | null;
  visits: Readonly<Record<string, Visit>>;
}

export const START: ArrivalState = { at: -Infinity, last: null, visits: {} };

const AWAY: Visit = {
  phase: "away",
  inside: 0,
  since: 0,
  outside: 0,
  at: -Infinity,
};

/** Whether nobody travels from one to the other in that time. */
function isJump(last: Fix | null, fix: Fix) {
  if (!last || fix.at - last.at > FRESH_MS) return false;
  const seconds = (fix.at - last.at) / 1000;
  return metresBetween(last, fix) > FASTEST_M_PER_S * seconds;
}

/** The visit after a position that counts for this target. */
function visitAfter(before: Visit, fix: Fix, target: Target): Visit {
  // After a gap, as in a tunnel, the counting starts again.
  const visit =
    fix.at - before.at > FRESH_MS
      ? { ...before, inside: 0, outside: 0 }
      : before;
  const metres = metresBetween(fix, target);
  const { arrival_radius_m: radius } = target;
  const isInside = metres <= radius;
  const inside = isInside ? visit.inside + 1 : 0;
  const since = visit.inside > 0 ? visit.since : fix.at;
  const outside = metres > radius * LEAVING ? visit.outside + 1 : 0;

  let { phase } = visit;
  const stayed = inside >= IN_A_ROW && fix.at - since >= STAY_MS;
  if (phase === "away" && stayed && !target.recorded) phase = "here";
  else if (phase === "here" && outside >= IN_A_ROW) phase = "left";
  return { phase, inside, since, outside, at: fix.at };
}

/** Takes in one position. `arrived` and `left` are the mission IDs of targets. */
export function step(
  state: ArrivalState,
  { at: takenAt, ...position }: Fix,
  targets: readonly Target[],
  now: number,
): { state: ArrivalState; arrived: string[]; left: string[] } {
  const arrived: string[] = [];
  const left: string[] = [];
  // Some devices stamp a position a little ahead of the clock of the page.
  const fix = { ...position, at: Math.min(takenAt, now) };
  if (now - fix.at > FRESH_MS || fix.at <= state.at)
    return { state, arrived, left };
  if (isJump(state.last, fix))
    return { state: { ...state, at: fix.at }, arrived, left };

  // Who has arrived once is remembered, also while the mission is no target.
  const visits: Record<string, Visit> = Object.fromEntries(
    Object.entries(state.visits).filter(([, { phase }]) => phase !== "away"),
  );
  for (const target of targets) {
    const key = `${target.id}/${target.occurrence_date}`;
    const before = state.visits[key] ?? AWAY;
    const limit = Math.max(GOOD_ACCURACY_M, target.arrival_radius_m);
    const visit =
      fix.accuracy < limit ? visitAfter(before, fix, target) : before;
    visits[key] = visit;
    if (visit.phase === before.phase) continue;
    (visit.phase === "here" ? arrived : left).push(target.id);
  }
  const last = fix.accuracy < GOOD_ACCURACY_M ? fix : state.last;
  return { state: { at: fix.at, last, visits }, arrived, left };
}
