import type { MissionStatus } from "@/engine/types";
import type { MissionKind } from "@/types/mission/mission";
import type { World, WorldMission } from "@/world/types";

export type GroupKey =
  "group_now" | "group_later" | "group_locked" | "group_done" | "group_other";

export interface MissionGroup {
  key: GroupKey;
  missions: WorldMission[];
}

/** The groups in the order they are shown, with the statuses each one holds. */
const GROUPS: readonly { key: GroupKey; statuses: readonly MissionStatus[] }[] =
  [
    { key: "group_now", statuses: ["active", "overdue", "available"] },
    { key: "group_later", statuses: ["upcoming"] },
    { key: "group_locked", statuses: ["locked"] },
    { key: "group_done", statuses: ["done", "skipped", "missed"] },
    { key: "group_other", statuses: ["dormant"] },
  ];

/** Active first, then overdue, then the rest. */
const RANK: Partial<Record<MissionStatus, number>> = { active: 0, overdue: 1 };

/** The time that orders a mission in its group. Dormant ones wait for their unlock. */
function timeOf(mission: WorldMission): string | null {
  return mission.derived.status === "dormant"
    ? mission.derived.unlocks_at
    : mission.derived.starts_at;
}

/** Earlier first, and no time last. */
function byTime(a: string | null, b: string | null) {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

function compare(a: WorldMission, b: WorldMission) {
  const rank = (RANK[a.derived.status] ?? 2) - (RANK[b.derived.status] ?? 2);
  return rank || byTime(timeOf(a), timeOf(b)) || a.title.localeCompare(b.title);
}

/**
 * The missions of the list, in groups. Empty groups are left out, and kinds
 * that the legend hides are left out too.
 */
export function groupMissions(
  world: World,
  hiddenKinds: readonly MissionKind[],
): MissionGroup[] {
  const shown = world.missions.filter(
    (mission) => !hiddenKinds.includes(mission.kind),
  );
  return GROUPS.flatMap(({ key, statuses }) => {
    const missions = shown
      .filter((mission) => statuses.includes(mission.derived.status))
      .toSorted(compare);
    return missions.length > 0 ? [{ key, missions }] : [];
  });
}
