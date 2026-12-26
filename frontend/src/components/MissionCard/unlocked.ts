import type { DerivedWorld } from "@/engine/types";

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
