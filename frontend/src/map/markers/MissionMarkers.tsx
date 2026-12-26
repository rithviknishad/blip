import type { WorldMission } from "@/world/types";

export interface MissionMarkersProps {
  /** What to draw. Hidden kinds are already left out. */
  missions: readonly WorldMission[];
  selectedId: string | null;
  onSelect: (missionId: string) => void;
}

/** Every mission with a place, on the live map. Packet 1B. */
export function MissionMarkers(_props: MissionMarkersProps) {
  return null;
}
