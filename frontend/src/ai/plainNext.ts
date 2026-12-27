/**
 * The mission to show when the AI is off or has failed. Plain rules, no words
 * from the AI. Order: the first rule with a match wins. In each rule, the missions
 * of the chapter in focus come first.
 */
import { byFocus } from "@/engine";
import type { MissionKind } from "@/types/mission/mission";
import type { World, WorldMission } from "@/world/types";

const KIND_ORDER: Record<MissionKind, number> = {
  main: 0,
  chore: 1,
  exploration: 2,
};
const SOON_MINUTES = 120;

/** Earlier start first, then title. A missing start comes last. */
function byStartThenTitle(a: WorldMission, b: WorldMission) {
  const sa = a.derived.starts_at ?? "\uffff";
  const sb = b.derived.starts_at ?? "\uffff";
  return sa.localeCompare(sb) || a.title.localeCompare(b.title);
}

/** Minutes from `now` to a local wall-clock time. Both are in the same zone. */
function minutesFrom(now: string, local: string) {
  return (
    (Date.parse(`${local.slice(0, 16)}:00Z`) -
      Date.parse(`${now.slice(0, 16)}:00Z`)) /
    60_000
  );
}

/** The first match, in this order: see docs/packets/phase-1/1q-director-core.md. */
export function plainNext(world: World): WorldMission | null {
  const missions = world.missions;
  const focusFirst = byFocus(world.focus?.id ?? null);
  const pick = (
    test: (mission: WorldMission) => boolean,
    order: (a: WorldMission, b: WorldMission) => number = byStartThenTitle,
  ) =>
    missions.filter(test).sort((a, b) => focusFirst(a, b) || order(a, b))[0] ??
    null;
  const status =
    (...names: string[]) =>
    (mission: WorldMission) =>
      names.includes(mission.derived.status);

  const active = pick(status("active"));
  if (active) return active;

  const overdue = pick(status("overdue"));
  if (overdue) return overdue;

  const availableMain = pick(
    (mission) => status("available")(mission) && mission.kind === "main",
  );
  if (availableMain) return availableMain;

  const startsSoon = pick(
    (mission) =>
      status("upcoming")(mission) &&
      mission.kind === "main" &&
      mission.derived.starts_at !== null &&
      mission.derived.starts_at.slice(0, 10) === world.local_now.slice(0, 10) &&
      minutesFrom(world.local_now, mission.derived.starts_at) <= SOON_MINUTES,
  );
  if (startsSoon) return startsSoon;

  // It can't wait for the chapter: soon it is too late for it.
  const runsOut = pick(
    ({ derived: { status, ends_at } }) =>
      status === "available" &&
      ends_at !== null &&
      minutesFrom(world.local_now, ends_at) <= SOON_MINUTES,
  );
  if (runsOut) return runsOut;

  const otherAvailable = pick(status("available"), (a, b) => {
    const ea = a.derived.ends_at ?? "\uffff";
    const eb = b.derived.ends_at ?? "\uffff";
    return (
      ea.localeCompare(eb) ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      byStartThenTitle(a, b)
    );
  });
  if (otherAvailable) return otherAvailable;

  return pick(status("upcoming"));
}
