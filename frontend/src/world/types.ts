/**
 * The day as every screen and the AI see it: missions joined with their place,
 * status and distance. Frozen: packet 1A builds it in `useWorld`.
 */
import type {
  DerivedChapter,
  DerivedStatus,
  LocalDateTime,
} from "@/engine/types";
import type { ChapterRead } from "@/types/chapter/chapter";
import type { MissionRead } from "@/types/mission/mission";
import type { Coordinates, PlaceRead } from "@/types/place/place";

export interface WorldMission extends MissionRead {
  derived: DerivedStatus;
  /** Null when the mission has no place. */
  place_read: PlaceRead | null;
  /** Straight line from the user. Null without a position or a place. */
  distance_m: number | null;
}

export interface WorldChapter extends ChapterRead {
  derived: DerivedChapter;
}

export interface World {
  /** False until missions, places, events and the user have loaded once. */
  ready: boolean;
  /** True when one of them failed and there is nothing saved to show. */
  failed: boolean;
  /** The instant of this world, ISO 8601. */
  now: string;
  /** The same instant on the user's clock. */
  local_now: LocalDateTime;
  timezone: string;
  /** In the order the API gave them. */
  missions: WorldMission[];
  /** In the order the API gave them. Empty until they have loaded. */
  chapters: WorldChapter[];
  /** The one of them that is in focus, or null while none is running. */
  focus: WorldChapter | null;
  places: PlaceRead[];
  /** Where the user is, or null. Never leaves the device. */
  position: Coordinates | null;
}
