/**
 * The day on the track of the HUD, from 05:00 to 02:00 of the next day. Pure:
 * the same world always gives the same slots. Packet 1L.
 *
 * Times of day have no zone: they are local to the user's timezone, as the
 * engine gives them. A slot before 05:00 starts at the left edge.
 */
import type { MissionKind } from "@/types/mission/mission";
import type { World } from "@/world/types";

export interface Slot {
  id: string;
  title: string;
  kind: MissionKind;
  /** In percent of the track. */
  left: number;
  width: number;
  /** True when the mission is over. */
  dim: boolean;
}

/** Minutes from midnight. The track runs from 05:00 to 26:00. */
const TRACK_START = 5 * 60;
const TRACK_END = 26 * 60;
const TRACK_SPAN = TRACK_END - TRACK_START;
/** A slot without an end, and the least width a slot may have, in percent. */
const DEFAULT_MINUTES = 45;
const MIN_WIDTH = 2.2;
const OVER = new Set(["done", "skipped", "missed"]);

/** Where a minute of the track is, in percent. */
export const trackLeft = (minute: number) =>
  ((minute - TRACK_START) / TRACK_SPAN) * 100;

/** `HH:MM` of a local time, `YYYY-MM-DDTHH:MM`. */
const minuteOf = (local: string) =>
  Number(local.slice(11, 13)) * 60 + Number(local.slice(14, 16));

/** Whole days from the date of `from` to the date of `to`. */
function daysBetween(from: string, to: string) {
  return (
    (Date.parse(`${to.slice(0, 10)}T00:00Z`) -
      Date.parse(`${from.slice(0, 10)}T00:00Z`)) /
    86_400_000
  );
}

/** Until 02:00 the track still shows the day before, which it ends with. */
function trackDate(now: string) {
  const day = new Date(`${now.slice(0, 10)}T00:00Z`);
  if (minuteOf(now) + 24 * 60 < TRACK_END) day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

/**
 * The missions that occur today with a start on this date, as slots on the
 * track, in the order they start. The later one comes last, so it is on top.
 */
export function daySlots(
  world: World,
  hiddenKinds: readonly MissionKind[],
): Slot[] {
  const today = trackDate(world.local_now);
  const found: { start: number; slot: Slot }[] = [];

  for (const mission of world.missions) {
    const { derived } = mission;
    if (hiddenKinds.includes(mission.kind)) continue;
    if (derived.occurrence_date !== today) continue;
    if (!derived.starts_at || derived.starts_at.slice(0, 10) !== today)
      continue;

    const start = minuteOf(derived.starts_at);
    let length = DEFAULT_MINUTES;
    if (derived.ends_at) {
      const end =
        daysBetween(today, derived.ends_at) * 24 * 60 +
        minuteOf(derived.ends_at);
      if (end > start) length = end - start;
    }

    // The part of the slot that is on the track, from 05:00 to 02:00.
    const from = Math.max(start, TRACK_START);
    const to = Math.min(Math.max(start + length, from), TRACK_END);
    const width = Math.max(MIN_WIDTH, ((to - from) / TRACK_SPAN) * 100);
    const left = Math.min(trackLeft(from), 100 - width);

    found.push({
      start,
      slot: {
        id: mission.id,
        title: mission.title,
        kind: mission.kind,
        left,
        width,
        dim: OVER.has(derived.status),
      },
    });
  }

  return found.toSorted((a, b) => a.start - b.start).map(({ slot }) => slot);
}

/**
 * Where the line for now is, in percent, or null when the time is outside the
 * track. Times from 00:00 to 01:59 belong to the end of the track.
 */
export function nowLeft(world: World): number | null {
  let minute = minuteOf(world.local_now);
  if (minute < TRACK_START) minute += 24 * 60;
  if (minute >= TRACK_END) return null;
  return trackLeft(minute);
}
