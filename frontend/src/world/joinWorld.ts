/**
 * Joins missions with their place, status and distance, for one instant. Pure:
 * the clock and the position come in as arguments.
 */
import { deriveWorld } from "@/engine";
import { localDateTime } from "@/engine/time";
import { metresBetween } from "@/lib/geo";
import type { EventRead } from "@/types/event/event";
import type { MissionRead } from "@/types/mission/mission";
import type { Coordinates, PlaceRead } from "@/types/place/place";
import type { World, WorldMission } from "@/world/types";

export interface JoinWorldInput {
  missions: MissionRead[];
  places: PlaceRead[];
  events: EventRead[];
  now: Date;
  timezone: string;
  position: Coordinates | null;
}

export function joinWorld(
  input: JoinWorldInput,
): Omit<World, "ready" | "failed"> {
  const { missions, places, events, now, timezone, position } = input;
  const instant = now.toISOString();
  const derived = deriveWorld({
    missions,
    places,
    events,
    now: instant,
    timezone,
  });
  const placeById = new Map(places.map((place) => [place.id, place]));

  const joined: WorldMission[] = missions.map((mission) => {
    const place = mission.place ? (placeById.get(mission.place) ?? null) : null;
    return {
      ...mission,
      derived: derived[mission.id],
      place_read: place,
      distance_m: position && place ? metresBetween(position, place) : null,
    };
  });

  return {
    now: instant,
    local_now: localDateTime(instant, timezone),
    timezone,
    missions: joined,
    places,
    position,
  };
}
