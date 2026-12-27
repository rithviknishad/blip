/** Made-up missions for the unit tests of the card and the list. Not real data. */
import type { DerivedStatus, MissionStatus } from "@/engine/types";
import type { MissionKind } from "@/types/mission/mission";
import type { PlaceRead } from "@/types/place/place";
import type { World, WorldMission } from "@/world/types";

export const NOW = "2026-12-28T06:20";

export function derivedOf(
  status: MissionStatus,
  extra: Partial<DerivedStatus> = {},
): DerivedStatus {
  return {
    status,
    reason: null,
    occurrence_date: "2026-12-28",
    starts_at: null,
    ends_at: null,
    unlocks_at: null,
    waiting_for: [],
    ...extra,
  };
}

const place = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Harbour gallery",
  arrival_radius_m: 100,
} as PlaceRead;

export function missionOf(
  id: string,
  title: string,
  derived: DerivedStatus,
  options: {
    kind?: MissionKind;
    withPlace?: boolean;
    distance?: number | null;
  } = {},
): WorldMission {
  const withPlace = options.withPlace ?? true;
  return {
    id,
    title,
    kind: options.kind ?? "main",
    place: withPlace ? place.id : null,
    starts_on: "2026-12-01",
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
    created_date: "2026-12-01",
    modified_date: "2026-12-01",
    derived,
    place_read: withPlace ? place : null,
    distance_m: options.distance === undefined ? 1200 : options.distance,
  };
}

export function worldOf(missions: WorldMission[]): World {
  return {
    ready: true,
    failed: false,
    now: "2026-12-27T00:50:00.000Z",
    local_now: NOW,
    timezone: "Asia/Kolkata",
    missions,
    chapters: [],
    focus: null,
    places: [place],
    position: null,
  };
}
