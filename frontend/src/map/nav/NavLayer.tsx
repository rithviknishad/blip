import type { WorldMission } from "@/world/types";

export interface NavLayerProps {
  /** The mission that is under way, or null. */
  target: WorldMission | null;
}

/** The user's position, the waypoint line and the edge arrow. Packet 1N. */
export function NavLayer(_props: NavLayerProps) {
  return null;
}
