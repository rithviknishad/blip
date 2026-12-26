/**
 * Input and output of the mission engine. Frozen: packet 1A writes the
 * functions, everything else only reads these types.
 *
 * The engine is pure. It does no I/O and never reads the clock.
 */
import type { EventRead } from "@/types/event/event";
import type { MissionRead } from "@/types/mission/mission";
import type { PlaceRead } from "@/types/place/place";

export const MISSION_STATUSES = [
  "dormant",
  "upcoming",
  "locked",
  "available",
  "active",
  "overdue",
  "done",
  "skipped",
  "missed",
] as const;
export type MissionStatus = (typeof MISSION_STATUSES)[number];

export const LOCK_REASONS = ["waiting_for", "place_closed"] as const;
export type LockReason = (typeof LOCK_REASONS)[number];

/**
 * Local wall-clock time in the user's timezone, `YYYY-MM-DDTHH:MM`, without an
 * offset. Two of them compare correctly as text.
 */
export type LocalDateTime = string;

export interface DerivedStatus {
  status: MissionStatus;
  /** Set only while `locked`. */
  reason: LockReason | null;
  /** `YYYY-MM-DD`, or null when nothing occurs now. */
  occurrence_date: string | null;
  starts_at: LocalDateTime | null;
  ends_at: LocalDateTime | null;
  unlocks_at: LocalDateTime | null;
  /** IDs of the missions that block this one, in the order of `after`. */
  waiting_for: string[];
}

export type EngineMission = Pick<
  MissionRead,
  | "id"
  | "title"
  | "kind"
  | "place"
  | "starts_on"
  | "ends_on"
  | "due_on"
  | "window_start"
  | "window_end"
  | "recurrence"
  | "overrides"
  | "after"
>;

export type EnginePlace = Pick<PlaceRead, "id" | "opening_rules">;

export type EngineEvent = Pick<
  EventRead,
  "id" | "verb" | "mission" | "occurrence_date" | "occurred_at" | "reverts"
>;

/** A mission named in `after`, with its own status at the same `now`. */
export interface PredecessorState {
  id: string;
  recurrence: EngineMission["recurrence"];
  derived: DerivedStatus;
}

export interface DeriveStatusInput {
  mission: EngineMission;
  /** Null when the mission has no place. */
  place: EnginePlace | null;
  /** In any order. Events of other missions are ignored. */
  events: readonly EngineEvent[];
  /** Predecessors that no longer exist are left out, and do not block. */
  predecessors: readonly PredecessorState[];
  /** ISO 8601 instant with an offset. */
  now: string;
  /** IANA name. */
  timezone: string;
}

export interface DeriveWorldInput {
  missions: readonly EngineMission[];
  places: readonly EnginePlace[];
  events: readonly EngineEvent[];
  now: string;
  timezone: string;
}

/** The status of every mission, by mission ID. */
export type DerivedWorld = Record<string, DerivedStatus>;
