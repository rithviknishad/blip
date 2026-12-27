/**
 * Joins missions with their place, status and distance, for one instant. Pure:
 * the clock and the position come in as arguments.
 */
import { deriveChapters, deriveWorld } from "@/engine";
import { localDateTime } from "@/engine/time";
import { metresBetween } from "@/lib/geo";
import type { ChapterRead } from "@/types/chapter/chapter";
import type { EventRead } from "@/types/event/event";
import type { MissionRead } from "@/types/mission/mission";
import type { Coordinates, PlaceRead } from "@/types/place/place";
import type { World, WorldMission } from "@/world/types";

/** Everything the status depends on. The position is not one of them. */
export interface FrameInput {
  missions: MissionRead[];
  chapters: ChapterRead[];
  places: PlaceRead[];
  events: EventRead[];
  now: Date;
  timezone: string;
}

/** The world without distances. Derived once for the same inputs. */
export type Frame = Omit<
  World,
  "ready" | "failed" | "position" | "missions"
> & {
  missions: Omit<WorldMission, "distance_m">[];
};

export function joinFrame(input: FrameInput): Frame {
  const { places, events, now, timezone } = input;
  const missions = input.missions.map(complete);
  const instant = now.toISOString();
  const derived = deriveWorld({
    missions,
    places,
    events,
    now: instant,
    timezone,
  });
  const states = deriveChapters({
    chapters: input.chapters,
    missions,
    derived,
    now: instant,
    timezone,
  });
  const chapters = input.chapters.map((chapter) => ({
    ...chapter,
    derived: states[chapter.id]!,
  }));
  const placeById = new Map(places.map((place) => [place.id, place]));
  return {
    now: instant,
    local_now: localDateTime(instant, timezone),
    timezone,
    missions: missions.map((mission) => ({
      ...mission,
      derived: derived[mission.id],
      place_read: mission.place ? (placeById.get(mission.place) ?? null) : null,
    })),
    chapters,
    focus: chapters.find(({ derived }) => derived.in_focus) ?? null,
    places,
  };
}

/** What was saved on this device before there were chapters lacks these. */
const complete = (mission: MissionRead): MissionRead => ({
  ...mission,
  chapter: mission.chapter ?? null,
  optional: mission.optional ?? false,
  checklist: mission.checklist ?? [],
});

/** Adds the distances from the user. Only this depends on the position. */
export function withPosition(
  frame: Frame,
  position: Coordinates | null,
): Omit<World, "ready" | "failed"> {
  const here = position
    ? { latitude: position.latitude, longitude: position.longitude }
    : null;
  return {
    ...frame,
    position: here,
    missions: frame.missions.map((mission) => ({
      ...mission,
      distance_m:
        here && mission.place_read
          ? metresBetween(here, mission.place_read)
          : null,
    })),
  };
}

export function joinWorld(
  input: FrameInput & { position: Coordinates | null },
): Omit<World, "ready" | "failed"> {
  return withPosition(joinFrame(input), input.position);
}
