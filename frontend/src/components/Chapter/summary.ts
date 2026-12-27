import { metresBetween } from "@/lib/geo";
import { pointsFor, type Completion } from "@/progress/progress";
import type { WorldChapter, WorldMission } from "@/world/types";

interface Tally {
  done: number;
  total: number;
}

export interface Summary {
  must: Tally;
  optional: Tally;
  /** How many different places something was finished at. */
  places: number;
  /**
   * From one of them to the next, in the order of what was finished. Straight lines
   * between saved places: nothing here knows where the user went (ADR 0029).
   */
  distance_m: number;
  points: number;
  /** Titles. */
  skipped: string[];
  open: string[];
}

/** What a chapter came to. Pure: the day and what was finished are arguments. */
export function summaryOf(
  { id }: WorldChapter,
  all: readonly WorldMission[],
  completions: readonly Completion[],
): Summary {
  const missions = new Map(
    all.filter(({ chapter }) => chapter === id).map((one) => [one.id, one]),
  );
  const told = new Set<string>();
  const done = new Set<string>();
  const places = new Set<string>();
  let last: WorldMission["place_read"] = null;
  let distance_m = 0;
  let points = 0;

  const inOrder = completions.toSorted(
    (a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at),
  );
  for (const completion of inOrder) {
    const mission = missions.get(completion.mission ?? "");
    const turn = `${completion.mission} ${completion.occurrence_date}`;
    // Told twice, such as by two devices: it was finished once.
    if (!mission || told.has(turn)) continue;
    told.add(turn);
    done.add(mission.id);
    points += pointsFor(completion);
    const place = mission.place_read;
    if (!place) continue;
    if (last) distance_m += metresBetween(last, place);
    places.add(place.id);
    last = place;
  }

  const summary: Summary = {
    must: { done: 0, total: 0 },
    optional: { done: 0, total: 0 },
    places: places.size,
    distance_m,
    points,
    skipped: [],
    open: [],
  };
  for (const { id: mission, title, optional, derived } of missions.values()) {
    const tally = optional ? summary.optional : summary.must;
    tally.total++;
    if (done.has(mission)) tally.done++;
    else if (derived.status === "skipped") summary.skipped.push(title);
    else if (derived.status !== "missed") summary.open.push(title);
  }
  return summary;
}
