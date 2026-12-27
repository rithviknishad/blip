/**
 * The only builder of what the AI reads. Every field is copied by name, so a
 * note, an address or a coordinate cannot leak in by accident (docs/contracts/README.md).
 */
import type {
  Snapshot,
  SnapshotChapter,
  SnapshotDay,
  SnapshotMission,
  SnapshotPlace,
} from "@/ai/types";
import {
  byFocus,
  deriveStatus,
  shownItems,
  type DerivedStatus,
  type EngineMission,
  type EnginePlace,
  type LocalDateTime,
} from "@/engine";
import { roughDistance } from "@/lib/format";
import { metresBetween } from "@/lib/geo";
import type { World, WorldMission } from "@/world/types";

const MAX_MISSIONS = 60;
const MAX_PLACES = 100;
const MAX_CHAPTERS = 20;
const DAYS_AHEAD = 7;
const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` plus some days. Calendar arithmetic only, so no zone applies. */
function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** An end at midnight belongs to the day before (docs/contracts/README.md). */
function endText(local: LocalDateTime | null) {
  if (local === null || !local.endsWith("T00:00")) return local;
  return `${addDays(local.slice(0, 10), -1)}T23:59`;
}

function engineMission(mission: WorldMission): EngineMission {
  return {
    id: mission.id,
    title: mission.title,
    kind: mission.kind,
    place: mission.place,
    starts_on: mission.starts_on,
    ends_on: mission.ends_on,
    due_on: mission.due_on,
    window_start: mission.window_start,
    window_end: mission.window_end,
    recurrence: mission.recurrence,
    overrides: mission.overrides,
    after: mission.after,
  };
}

function enginePlace(mission: WorldMission): EnginePlace | null {
  const place = mission.place_read;
  return place ? { id: place.id, opening_rules: place.opening_rules } : null;
}

/** The days of the next week on which a repeating mission occurs. */
export function nextDays(mission: WorldMission, today: string): SnapshotDay[] {
  if (mission.recurrence.type === "once") return [];
  const days: SnapshotDay[] = [];
  for (let offset = 0; offset < DAYS_AHEAD; offset++) {
    const date = addDays(today, offset);
    const { occurrence_date } = deriveStatus({
      mission: engineMission(mission),
      place: enginePlace(mission),
      events: [],
      predecessors: [],
      now: `${date}T23:59:00Z`,
      timezone: "UTC",
    });
    if (occurrence_date !== date) continue;
    const override = mission.overrides.find((day) => day.date === date);
    days.push({
      date,
      start: override ? override.window_start : mission.window_start,
      end: override ? override.window_end : mission.window_end,
    });
  }
  return days;
}

/** Only the words and the tick. An ID would be of no use to the AI. */
const items = (...args: Parameters<typeof shownItems>) =>
  shownItems(...args).map(({ text, ticked }) => ({ text, ticked }));

export function snapshotMission(
  mission: WorldMission,
  days: SnapshotDay[],
  today: string,
): SnapshotMission {
  const derived: DerivedStatus = mission.derived;
  return {
    id: mission.id,
    title: mission.title,
    kind: mission.kind,
    status: derived.status,
    reason: derived.reason,
    waiting_for: [...derived.waiting_for],
    starts_at: derived.starts_at,
    ends_at: endText(derived.ends_at),
    unlocks_at: derived.unlocks_at,
    repeats: mission.recurrence.type,
    next_days: days,
    place: mission.place_read?.name ?? null,
    distance:
      mission.distance_m === null ? null : roughDistance(mission.distance_m),
    estimate_minutes: mission.estimate_minutes,
    chapter: mission.chapter,
    optional: mission.optional,
    checklist: items(mission, derived, today),
  };
}

/** Missions that occur today or are overdue come first. Then the next date. */
function orderMissions(world: World, today: string) {
  const rows = world.missions.flatMap((mission) => {
    const occursToday = mission.derived.occurrence_date === today;
    const finished =
      mission.derived.status === "done" || mission.derived.status === "skipped";
    // Finished missions are only shown for today.
    if (finished && !occursToday) return [];
    const nextDate =
      mission.derived.starts_at?.slice(0, 10) ??
      mission.derived.occurrence_date ??
      null;
    const first = occursToday || mission.derived.status === "overdue" ? 0 : 1;
    return [{ mission, first, nextDate }];
  });
  const focusFirst = byFocus(world.focus?.id ?? null);
  rows.sort(
    (a, b) =>
      a.first - b.first ||
      focusFirst(a.mission, b.mission) ||
      (a.nextDate ?? "\uffff").localeCompare(b.nextDate ?? "\uffff"),
  );
  return rows.slice(0, MAX_MISSIONS);
}

function snapshotPlaces(world: World): SnapshotPlace[] {
  const position = world.position;
  const rows = world.places.map((place) => ({
    place,
    metres: position ? metresBetween(position, place) : null,
  }));
  rows.sort(
    (a, b) =>
      (a.metres ?? 0) - (b.metres ?? 0) ||
      a.place.name.localeCompare(b.place.name),
  );
  return rows.slice(0, MAX_PLACES).map(({ place, metres }) => ({
    id: place.id,
    name: place.name,
    aliases: [...place.aliases],
    category: place.category,
    distance: metres === null ? null : roughDistance(metres),
  }));
}

/** Those that run or are still to come, the one in focus first. */
function snapshotChapters(world: World, today: string): SnapshotChapter[] {
  return world.chapters
    .flatMap((chapter) => {
      const { status, in_focus, must } = chapter.derived;
      if (status === "finished") return [];
      return {
        id: chapter.id,
        title: chapter.title,
        status,
        in_focus,
        starts_on: chapter.starts_on,
        ends_on: chapter.ends_on,
        to_do: must.total - must.settled,
        checklist: items(chapter, null, today),
      };
    })
    .sort(
      (a, b) =>
        Number(b.in_focus) - Number(a.in_focus) ||
        a.starts_on.localeCompare(b.starts_on),
    )
    .slice(0, MAX_CHAPTERS);
}

/** The day, as the AI sees it. Built only here. */
export function buildSnapshot(world: World): Snapshot {
  const today = world.local_now.slice(0, 10);
  const missions = orderMissions(world, today).map(({ mission }) =>
    snapshotMission(mission, nextDays(mission, today), today),
  );
  return {
    now: world.local_now,
    weekday: new Intl.DateTimeFormat("en", {
      weekday: "long",
      timeZone: "UTC",
    }).format(new Date(`${today}T00:00:00Z`)),
    timezone: world.timezone,
    missions,
    places: snapshotPlaces(world),
    chapters: snapshotChapters(world, today),
  };
}
