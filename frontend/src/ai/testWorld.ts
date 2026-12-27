/**
 * A hand-made World for the tests in this folder. Nothing here is a real place
 * or routine: it is the sample world, invented for the tests.
 */
import type { DerivedStatus, MissionStatus } from "@/engine/types";
import type { ChapterRead } from "@/types/chapter/chapter";
import type {
  MissionKind,
  MissionRead,
  Recurrence,
} from "@/types/mission/mission";
import type { Coordinates, PlaceRead } from "@/types/place/place";
import { joinWorld } from "@/world/joinWorld";
import type { World, WorldMission } from "@/world/types";
import sampleChapterFile from "@contracts/sample-chapter.json";
import sampleWorld from "@contracts/sample-world.json";

export const idOf = (n: number, group = 2) =>
  `${String(group)}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export function place(patch: Partial<PlaceRead> = {}): PlaceRead {
  return {
    id: idOf(1, 1),
    name: "Harbour ferry jetty",
    aliases: ["jetty"],
    latitude: 9.98388,
    longitude: 76.27284,
    arrival_radius_m: 100,
    category: "transport",
    opening_rules: [],
    source: "osm",
    notes: "",
    created_date: "2026-12-25T04:30:00Z",
    modified_date: "2026-12-25T04:30:00Z",
    ...patch,
  };
}

export function derived(
  status: MissionStatus,
  patch: Partial<DerivedStatus> = {},
): DerivedStatus {
  return {
    status,
    reason: null,
    occurrence_date: null,
    starts_at: null,
    ends_at: null,
    unlocks_at: null,
    waiting_for: [],
    ...patch,
  };
}

export function mission(
  n: number,
  patch: Partial<Omit<WorldMission, "derived">> & {
    title?: string;
    kind?: MissionKind;
    recurrence?: Recurrence;
    derived?: Partial<DerivedStatus> & { status?: MissionStatus };
  } = {},
): WorldMission {
  const { derived: d, ...rest } = patch;
  const base: MissionRead = {
    id: idOf(n),
    title: `Mission ${n}`,
    kind: "chore",
    place: null,
    starts_on: "2026-12-26",
    ends_on: null,
    due_on: null,
    window_start: null,
    window_end: null,
    recurrence: { type: "once" },
    overrides: [],
    after: [],
    estimate_minutes: null,
    notes: "",
    chapter: null,
    optional: false,
    checklist: [],
    created_date: "2026-12-25T04:30:00Z",
    modified_date: "2026-12-25T04:30:00Z",
  };
  return {
    ...base,
    ...rest,
    derived: derived(d?.status ?? "upcoming", d),
    place_read: rest.place_read ?? null,
    distance_m: rest.distance_m ?? null,
  };
}

export function world(patch: Partial<World> = {}): World {
  return {
    ready: true,
    failed: false,
    now: "2026-12-28T00:50:00.000Z",
    local_now: "2026-12-28T06:20",
    timezone: "Asia/Kolkata",
    missions: [],
    chapters: [],
    focus: null,
    places: [],
    position: null,
    ...patch,
  };
}

/**
 * The sample world, joined by the real engine at a local time in its zone.
 * Used where the answer must match the contract, not a hand-made status.
 */
export function sampleWorldAt(
  localNow: string,
  position: Coordinates | null = null,
  { withChapter = false } = {},
): World {
  const stamps = {
    created_date: "2026-12-25T04:30:00Z",
    modified_date: "2026-12-25T04:30:00Z",
  };
  const placeIds = new Map(sampleWorld.places.map(({ key, id }) => [key, id]));
  const missionIds = new Map(
    sampleWorld.missions.map(({ key, id }) => [key, id]),
  );
  const places = sampleWorld.places.map(
    ({ key: _key, ...place }) => ({ ...place, ...stamps }) as PlaceRead,
  );
  const missions = sampleWorld.missions.map(
    ({ key: _key, place, after, ...mission }) =>
      ({
        ...mission,
        place: place ? (placeIds.get(place) ?? null) : null,
        after: after.map((key) => missionIds.get(key) ?? key),
        ...stamps,
      }) as MissionRead,
  );
  const { chapters, chapterMissions } = sampleChapter(stamps, placeIds);
  if (withChapter) missions.push(...chapterMissions);
  return {
    ready: true,
    failed: false,
    ...joinWorld({
      missions,
      chapters: withChapter ? chapters : [],
      places,
      events: [],
      now: new Date(`${localNow}:00+05:30`),
      timezone: sampleWorld.timezone,
      position,
    }),
  };
}

/** The chapter of sample-chapter.json, and its missions. */
export function sampleChapter(
  stamps: { created_date: string; modified_date: string },
  placeIds: ReadonlyMap<string, string>,
) {
  const { chapter, missions } = sampleChapterFile;
  const { key: _key, ...rest } = chapter;
  const ids = new Map(missions.map(({ key, id }) => [key, id]));
  return {
    chapters: [{ ...rest, ...stamps }] as ChapterRead[],
    chapterMissions: missions.map(
      ({ key: _missionKey, place, after, ...mission }) =>
        ({
          ...mission,
          place: placeIds.get(place) ?? null,
          after: after.map((key: string) => ids.get(key)),
          chapter: chapter.id,
          ...stamps,
        }) as MissionRead,
    ),
  };
}
