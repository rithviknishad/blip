import { positionAtom } from "@/atoms/position";
import { EdgeArrow } from "@/map/nav/EdgeArrow";
import { Me } from "@/map/nav/Me";
import { useWatchPosition } from "@/map/nav/useWatchPosition";
import { Waypoint } from "@/map/nav/Waypoint";
import { useGuide } from "@/map/route/useGuide";
import { useDistanceTo, wayAtom } from "@/map/route/wayAtom";
import type { WorldMission } from "@/world/types";
import { useAtomValue } from "jotai";

export interface NavLayerProps {
  /** The mission that is under way, or null. */
  target: WorldMission | null;
  /** The card of a mission or of an offer is open. */
  hasCard?: boolean;
}

/** The user's position, the line to the mission and the edge arrow. Packet 1N, 3G. */
export function NavLayer({ target, hasCard = false }: NavLayerProps) {
  useWatchPosition();
  const position = useAtomValue(positionAtom);
  const place = target?.place_read ?? null;
  useGuide(position, place);
  const drawn = useAtomValue(wayAtom);
  const distance = useDistanceTo()(place, target?.distance_m ?? null);
  return (
    <>
      <Me position={position} />
      <Waypoint drawn={drawn} distance={distance} />
      <EdgeArrow
        target={target && { ...target, distance_m: distance }}
        hasCard={hasCard}
      />
    </>
  );
}
