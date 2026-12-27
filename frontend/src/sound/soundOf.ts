import type { BatchResult } from "@/commands/types";
import type { SoundName } from "@/sound/sounds";

/** One request is heard once, by the best of what it did. */
const BEST_FIRST = [
  ["complete", "complete"],
  ["start_navigation", "started"],
  ["create_mission", "added"],
] as const satisfies readonly (readonly [string, SoundName])[];

/**
 * What a request sounds like when it has worked. Null for all else: what went wrong
 * is heard with the notice that says so, and an area when its ground opens.
 */
export function soundOf({ ok, results }: BatchResult): SoundName | null {
  if (!ok) return null;
  const did = new Set(results.map(({ name }) => name));
  return BEST_FIRST.find(([command]) => did.has(command))?.[1] ?? null;
}
