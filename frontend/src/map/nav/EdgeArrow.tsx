import { floorAtom, reachAtom } from "@/atoms/hud";
import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { distanceText } from "@/lib/format";
import { bearingBetween } from "@/lib/geo";
import { frameMap, mapAtom } from "@/map/mapAtom";
import { edgeArrow, freeArea } from "@/map/nav/edge";
import type { WorldMission } from "@/world/types";
import { useAtomValue } from "jotai";
import { Navigation2Icon } from "lucide-react";
import { useEffect, useReducer } from "react";
import { createPortal } from "react-dom";

/** Half of its height. Pixels. */
const HALF = 16;

const turn = (degrees: number) => ((degrees % 360) + 360) % 360;

/**
 * An arrow at the edge of the map that points to the active mission while it
 * is out of view. A tap frames the mission.
 */
export function EdgeArrow({
  target,
  hasCard,
}: {
  target: WorldMission | null;
  hasCard: boolean;
}) {
  const map = useAtomValue(mapAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const { top } = useAtomValue(reachAtom);
  const bottom = useAtomValue(floorAtom);
  const picking = useAtomValue(pickingAtom);
  const docked = useIsDocked();
  // A move of the map draws again; the placement is worked out while drawing.
  const [, redraw] = useReducer((count: number) => count + 1, 0);

  const latitude = target?.place_read?.latitude;
  const longitude = target?.place_read?.longitude;
  const distance = target?.distance_m ?? null;

  useEffect(() => {
    if (!map) return;
    map.on("move", redraw);
    map.on("resize", redraw);
    return () => {
      map.off("move", redraw);
      map.off("resize", redraw);
    };
  }, [map]);

  if (
    !map ||
    picking ||
    !target ||
    latitude === undefined ||
    longitude === undefined ||
    distance === null
  )
    return null;

  const goal = { latitude, longitude };
  const { clientWidth: width, clientHeight: height } = map.getContainer();
  const area = freeArea({
    size: { width, height },
    insets: { left: insets.left, top, bottom },
    docked,
    hasCard,
  });
  // Between a high panel and the objective there is no room for it.
  if (area.top - HALF < top || area.bottom + HALF > height - bottom)
    return null;
  const centre = map.getCenter();
  const bearing = bearingBetween(
    { latitude: centre.lat, longitude: centre.lng },
    goal,
  );
  const onMap = map.getBounds().contains([longitude, latitude]);
  const point = onMap ? map.project([longitude, latitude]) : null;
  const arrow = edgeArrow({
    point: point && { x: point.x, y: point.y },
    area,
    angle: turn(bearing - map.getBearing()),
  });
  if (!arrow) return null;

  return createPortal(
    <button
      type="button"
      className="edge focus-ring"
      aria-label={`${target.title}, ${distanceText(distance)}`}
      style={{
        transform: `translate(${arrow.x}px, ${arrow.y}px) translate(-50%, -50%)`,
      }}
      onClick={() => frameMap(map, insets, goal)}
    >
      <Navigation2Icon
        aria-hidden
        style={{ transform: `rotate(${arrow.angle}deg)` }}
      />
      <span>{distanceText(distance)}</span>
    </button>,
    map.getContainer(),
  );
}
