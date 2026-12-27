import type { MissionStatus } from "@/engine/types";
import type { WorldMission } from "@/world/types";

/** Least important first. The selected mission is drawn after all of these. */
const ORDER: readonly MissionStatus[] = [
  "skipped",
  "missed",
  "done",
  "dormant",
  "locked",
  "upcoming",
  "available",
  "overdue",
  "active",
];

/** Missions at one place stand this many pixels apart. */
const SIDE_BY_SIDE_PX = 34;

/** Statuses that a locked mission turns into when its waiting ends. */
const UNLOCKED_TO: ReadonlySet<MissionStatus> = new Set([
  "available",
  "upcoming",
  "active",
]);

/**
 * The missions that stand on the map, the most important last. Those that step back
 * for the chapter in focus come before all others. Missions
 * without a place are left out. A dormant repeating mission is left out too,
 * unless it is selected; a dormant mission that happens once is drawn, since
 * it is still to come.
 */
export function drawn(
  missions: readonly WorldMission[],
  selectedId: string | null,
  background: ReadonlySet<string> = new Set(),
): WorldMission[] {
  const rank = ({ id, derived }: WorldMission) => {
    if (id === selectedId) return ORDER.length;
    const own = ORDER.indexOf(derived.status);
    return background.has(id) ? own - ORDER.length : own;
  };
  return missions
    .filter(
      (mission) =>
        mission.place_read !== null &&
        (mission.derived.status !== "dormant" ||
          mission.recurrence.type === "once" ||
          mission.id === selectedId),
    )
    .map((mission, index) => ({ mission, index }))
    .sort((a, b) => rank(a.mission) - rank(b.mission) || a.index - b.index)
    .map(({ mission }) => mission);
}

/**
 * The horizontal offset, in pixels, of each mission that has a place. Missions
 * at the same place are spread out around it, sorted by ID.
 */
export function shifts(missions: readonly WorldMission[]): Map<string, number> {
  const byPlace = new Map<string, string[]>();
  for (const { id, place_read } of missions) {
    if (!place_read) continue;
    const ids = byPlace.get(place_read.id) ?? [];
    ids.push(id);
    byPlace.set(place_read.id, ids);
  }
  const result = new Map<string, number>();
  for (const ids of byPlace.values()) {
    const sorted = [...ids].sort();
    const n = sorted.length;
    sorted.forEach((id, i) =>
      result.set(id, (i - (n - 1) / 2) * SIDE_BY_SIDE_PX),
    );
  }
  return result;
}

/**
 * What changed since the last draw. `landed` are missions that are new in
 * `after`. `unlocked` were locked and now are not. A first draw changes nothing.
 */
export function changes(
  before: readonly WorldMission[] | null,
  after: readonly WorldMission[],
): { landed: string[]; unlocked: string[] } {
  if (before === null) return { landed: [], unlocked: [] };
  const previous = new Map(before.map((mission) => [mission.id, mission]));
  const landed = after
    .filter((mission) => !previous.has(mission.id))
    .map(({ id }) => id);
  const unlocked = after
    .filter(
      (mission) =>
        previous.get(mission.id)?.derived.status === "locked" &&
        UNLOCKED_TO.has(mission.derived.status),
    )
    .map(({ id }) => id);
  return { landed, unlocked };
}
