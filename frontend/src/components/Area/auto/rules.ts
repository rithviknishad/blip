/** Which missions ask for ground, and which areas go again. Pure. */
import type { Memory } from "@/components/Area/auto/memory";
import { cellAt } from "@/map/areas";
import type { AreaRead, Cell } from "@/types/area/area";
import type { MissionRead } from "@/types/mission/mission";
import type { PlaceRead } from "@/types/place/place";

/** The place of each mission that has one. */
export function placesOf(
  missions: readonly MissionRead[],
  places: readonly PlaceRead[],
): [mission: string, PlaceRead][] {
  const byId = new Map(places.map((place) => [place.id, place]));
  return missions.flatMap(({ id, place }) => {
    const found = place && byId.get(place);
    return found ? [[id, found]] : [];
  });
}

const DAY_MS = 24 * 60 * 60_000;
const UNSEEN_MS = 60 * DAY_MS;

/** Areas that came by themselves and that nobody has any use for here. */
export function unused(
  { seen }: Pick<Memory, "seen">,
  areas: readonly AreaRead[],
  places: readonly PlaceRead[],
  now: number,
): AreaRead[] {
  const withPlace = new Set(places.map(cellAt));
  return areas.filter(
    ({ cell, is_home }) =>
      !is_home &&
      !withPlace.has(cell) &&
      now - (seen[cell] ?? Infinity) > UNSEEN_MS,
  );
}

/** What was looked at now. Null when that is known, so that nothing is written. */
export function seenNow(
  { seen }: Pick<Memory, "seen">,
  inView: Iterable<Cell>,
  now: number,
): Memory["seen"] | null {
  const fresh = [...new Set(inView)].filter(
    (cell) => now - (seen[cell] ?? Infinity) > DAY_MS,
  );
  if (!fresh.length) return null;
  return { ...seen, ...Object.fromEntries(fresh.map((cell) => [cell, now])) };
}
