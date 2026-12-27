import type { MissionStatus } from "@/engine/types";
import type { MissionKind } from "@/types/mission/mission";
import type { World, WorldMission } from "@/world/types";

export type GroupKey =
  /** What is left of the chapter in focus. It comes before the rest of the day. */
  | "group_chapter"
  | "group_now"
  | "group_later"
  | "group_locked"
  | "group_done"
  | "group_other";

export interface MissionGroup {
  key: GroupKey;
  missions: WorldMission[];
}

/** The groups in the order they are shown, with the statuses each one holds. */
const GROUPS: readonly {
  key: Exclude<GroupKey, "group_chapter">;
  statuses: readonly MissionStatus[];
}[] = [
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

const isOver = ({ derived }: WorldMission) =>
  ["done", "skipped", "missed"].includes(derived.status);

/**
 * The missions of the list, in groups. Empty groups are left out, and kinds
 * that the legend hides are left out too. The chapter in focus stays, because its
 * name is also the way to it.
 */
export function groupMissions(
  world: World,
  hiddenKinds: readonly MissionKind[],
): MissionGroup[] {
  const shown = world.missions.filter(
    (mission) => !hiddenKinds.includes(mission.kind),
  );
  const groupsOf = (missions: readonly WorldMission[]) =>
    GROUPS.flatMap(({ key, statuses }) => {
      const own = missions
        .filter((mission) => statuses.includes(mission.derived.status))
        .toSorted(compare);
      return own.length > 0 ? [{ key, missions: own }] : [];
    });

  const { focus } = world;
  if (!focus) return groupsOf(shown);
  const isInFocus = (mission: WorldMission) =>
    mission.chapter === focus.id && !isOver(mission);
  return [
    {
      key: "group_chapter",
      // In the same order as the day: now, later, locked, another day.
      missions: groupsOf(shown.filter(isInFocus)).flatMap(
        ({ missions }) => missions,
      ),
    },
    ...groupsOf(shown.filter((mission) => !isInFocus(mission))),
  ];
}
