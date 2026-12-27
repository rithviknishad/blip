/**
 * What Blip may offer: my own places that I haven't been to lately, and places
 * of the map. Closed ones, and those too far for the time, are left out here.
 */
import { fits, reachOf, usualHours } from "@/ai/side-missions/fits";
import type { FreeTime } from "@/ai/side-missions/freeTime";
import type { Hidden } from "@/ai/side-missions/memory";
import { tilePlaces } from "@/ai/side-missions/tilePlaces";
import type { LocalDateTime } from "@/engine/types";
import { metresBetween } from "@/lib/geo";
import type { EventRead } from "@/types/event/event";
import type {
  Coordinates,
  PlaceCategory,
  PlaceRead,
  PlaceSearchResult,
} from "@/types/place/place";
import type { World } from "@/world/types";

export interface Candidate {
  /** The saved place, or null for one of the map. */
  place_id: string | null;
  /** The same for both, as the search gives it. */
  found: PlaceSearchResult;
  /** In a straight line from the point that was asked about. */
  metres: number;
  /** Null when it never closes, or when nobody knows its hours. */
  closes: LocalDateTime | null;
}

/** The server takes no more. */
const MOST = 20;
/** Room for places of the map, also when I have many of my own. */
const MOST_OF_MINE = 10;
const RECENT_DAYS = 14;
const DAY_MS = 86_400_000;
/** The same name within this many metres is the same place. */
const SAME_PLACE_METRES = 300;

/** Places to go to for its own sake. Nobody walks to a clinic for fun. */
const NICE: ReadonlySet<PlaceCategory> = new Set([
  "outdoors",
  "culture",
  "food",
  "shop",
  "other",
]);

type Named = Coordinates & { name: string };

export const isSamePlace = (a: Named, b: Named) =>
  a.name.trim().toLowerCase() === b.name.trim().toLowerCase() &&
  metresBetween(a, b) < SAME_PLACE_METRES;

/** IDs of the places where something was finished or reached lately. */
export function visitedLately(world: World, events: readonly EventRead[]) {
  const undone = new Set(events.map(({ reverts }) => reverts));
  const since = Date.parse(world.now) - RECENT_DAYS * DAY_MS;
  const placeOf = new Map(world.missions.map(({ id, place }) => [id, place]));
  const visited = new Set<string>();
  for (const { id, verb, mission, occurred_at } of events) {
    if (verb !== "completed" && verb !== "arrived") continue;
    if (undone.has(id) || Date.parse(occurred_at) < since) continue;
    const place = mission && placeOf.get(mission);
    if (place) visited.add(place);
  }
  return visited;
}

/** Places that a mission leads to already, today or later. */
const TAKEN = new Set(["active", "overdue", "available", "upcoming", "locked"]);

/** My own places, the closest first. */
export function savedCandidates(input: {
  world: World;
  events: readonly EventRead[];
  hidden: readonly Hidden[];
  point: Coordinates;
  time: FreeTime;
}): Candidate[] {
  const { world, events, hidden, point, time } = input;
  const visited = visitedLately(world, events);
  const taken = new Set(
    world.missions
      .filter(({ derived }) => TAKEN.has(derived.status))
      .map(({ place }) => place),
  );
  const mayBe = (place: PlaceRead) =>
    NICE.has(place.category) &&
    !visited.has(place.id) &&
    !taken.has(place.id) &&
    !hidden.some((other) => isSamePlace(place, other));
  return world.places
    .filter(mayBe)
    .flatMap((place) => {
      const metres = metresBetween(point, place);
      const spot = { metres, rules: place.opening_rules };
      const open = fits(spot, world.local_now, time.minutes);
      const { id, name, latitude, longitude, category } = place;
      const found = {
        name,
        address: "",
        latitude,
        longitude,
        category,
        osm_id: id,
      };
      return open ? [{ place_id: id, found, metres, closes: open.closes }] : [];
    })
    .sort((a, b) => a.metres - b.metres);
}

/** Places of the map that are not mine, the closest first. */
function mapCandidates(
  found: readonly PlaceSearchResult[],
  input: Parameters<typeof savedCandidates>[0],
): Candidate[] {
  const { world, hidden, point, time } = input;
  const known: Named[] = [...world.places, ...hidden];
  const candidates: Candidate[] = [];
  for (const place of found) {
    if (known.some((other) => isSamePlace(place, other))) continue;
    known.push(place); // A park is often there as a point and as an area.
    const metres = metresBetween(point, place);
    // Its hours are not known, so they are not told either.
    const rules = usualHours(place.category);
    if (fits({ metres, rules }, world.local_now, time.minutes))
      candidates.push({ place_id: null, found: place, metres, closes: null });
  }
  return candidates.sort((a, b) => a.metres - b.metres);
}

/** The closest of each category, then the second closest of each, and so on. */
function mixed(candidates: readonly Candidate[]) {
  const seen = new Map<PlaceCategory, number>();
  return candidates
    .map((candidate) => {
      const { category } = candidate.found;
      const turn = seen.get(category) ?? 0;
      seen.set(category, turn + 1);
      return { candidate, turn };
    })
    .sort((a, b) => a.turn - b.turn)
    .map(({ candidate }) => candidate);
}

/** At most 20, my own first. Nobody is asked: all of it is on the map already. */
export async function findCandidates(
  input: Parameters<typeof savedCandidates>[0],
  signal: AbortSignal,
): Promise<Candidate[]> {
  const { point, time } = input;
  const saved = savedCandidates(input).slice(0, MOST_OF_MINE);
  const inTiles = await tilePlaces(point, reachOf(time.minutes), signal);
  const others = mixed(mapCandidates(inTiles, input));
  return [...saved, ...others].slice(0, MOST);
}
