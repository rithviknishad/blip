import { deriveWorld } from "@/engine";
import type {
  DerivedWorld,
  EngineEvent,
  EngineMission,
  EnginePlace,
} from "@/engine/types";

/**
 * The missions that were waiting for another one, and are free now. A mission
 * that was deleted in between is not "unlocked".
 */
export function unlockedBy(
  before: DerivedWorld,
  after: DerivedWorld,
): string[] {
  return Object.keys(before).filter((id) => {
    const was = before[id];
    const now = after[id];
    return (
      was?.status === "locked" &&
      was.reason === "waiting_for" &&
      now !== undefined &&
      now.status !== "locked"
    );
  });
}

interface CompletionInput {
  missions: readonly EngineMission[];
  places: readonly EnginePlace[];
  /** The events the cache held before the command: without the new one. */
  eventsBefore: readonly EngineEvent[];
  /** The events after it: with the new one. */
  eventsAfter: readonly EngineEvent[];
  timezone: string;
  /** One instant for both worlds, so only the events differ. ISO 8601. */
  now: string;
}

/** The missions a completion unlocked, with both worlds worked out at the same instant. */
export function unlockedByCompletion({
  missions,
  places,
  eventsBefore,
  eventsAfter,
  timezone,
  now,
}: CompletionInput): string[] {
  const before = deriveWorld({
    missions,
    places,
    events: eventsBefore,
    now,
    timezone,
  });
  const after = deriveWorld({
    missions,
    places,
    events: eventsAfter,
    now,
    timezone,
  });
  return unlockedBy(before, after);
}
