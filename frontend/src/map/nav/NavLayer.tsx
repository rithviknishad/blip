import { positionAtom } from "@/atoms/position";
import { EdgeArrow } from "@/map/nav/EdgeArrow";
import { Me } from "@/map/nav/Me";
import { useWatchPosition } from "@/map/nav/useWatchPosition";
import { Waypoint } from "@/map/nav/Waypoint";
import type { WorldMission } from "@/world/types";
import { useAtomValue } from "jotai";

export interface NavLayerProps {
  /** The mission that is under way, or null. */
  target: WorldMission | null;
}

/** The user's position, the waypoint line and the edge arrow. Packet 1N. */
export function NavLayer({ target }: NavLayerProps) {
  useWatchPosition();
  const position = useAtomValue(positionAtom);
  const place = target?.place_read ?? null;
  return (
    <>
      <Me position={position} />
      <Waypoint
        from={position}
        to={place}
        distance={target?.distance_m ?? null}
      />
      <EdgeArrow target={target} />
    </>
  );
}
