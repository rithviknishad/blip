import type { Drawn } from "@/map/route/guide";
import type { Coordinates } from "@/types/place/place";
import { atom, useAtomValue } from "jotai";
import { useCallback } from "react";

/**
 * The line to the active mission, or null while there is none. It says where the user
 * is and where they go, so it lives here, in memory, and nowhere else. It is never
 * saved, logged or sent, and the AI is told only the straight distance.
 */
export const wayAtom = atom<Drawn | null>(null);

/**
 * What to write as the distance of a place: the length of the way that is drawn to
 * it, or else the straight line, `metres`. Only for the screen.
 */
export function useDistanceTo() {
  const drawn = useAtomValue(wayAtom);
  return useCallback(
    (place: Coordinates | null, metres: number | null) =>
      metres !== null &&
      place?.latitude === drawn?.goal.latitude &&
      place?.longitude === drawn?.goal.longitude
        ? (drawn?.metres ?? metres)
        : metres,
    [drawn],
  );
}
