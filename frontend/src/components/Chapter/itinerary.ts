import type { WorldChapter, WorldMission } from "@/world/types";

export interface Day {
  /** `YYYY-MM-DD`. */
  date: string;
  missions: WorldMission[];
}

/** The day that a mission stands under: its own, or the turn that it is about. */
function dayOf({ recurrence, starts_on, derived }: WorldMission) {
  if (recurrence.type === "once") return starts_on;
  return (
    derived.occurrence_date ?? derived.unlocks_at?.slice(0, 10) ?? starts_on
  );
}

/** The time that a mission begins on its day, as `HH:MM`, or null for any time. */
export function startTime(mission: WorldMission) {
  const day = dayOf(mission);
  const single = mission.overrides.find(({ date }) => date === day);
  return (single ?? mission).window_start;
}

/** The missions of a chapter, day by day. Those with a time come after those without. */
export function itineraryOf(
  { id }: Pick<WorldChapter, "id">,
  missions: readonly WorldMission[],
): Day[] {
  const days = new Map<string, WorldMission[]>();
  const own = missions
    .filter(({ chapter }) => chapter === id)
    .toSorted(
      (a, b) =>
        dayOf(a).localeCompare(dayOf(b)) ||
        (startTime(a) ?? "").localeCompare(startTime(b) ?? "") ||
        a.title.localeCompare(b.title),
    );
  for (const mission of own) {
    const date = dayOf(mission);
    days.set(date, [...(days.get(date) ?? []), mission]);
  }
  return [...days].map(([date, on]) => ({ date, missions: on }));
}
