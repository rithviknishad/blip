import type { MissionStatus } from "@/engine/types";
import { cn } from "@/lib/utils";
import {
  markerSvg,
  type MarkerKind,
  type MarkerState,
} from "@design/markers.mjs";
import { useCallback } from "react";

/** The art has seven states. The other two look like their nearest one. */
export function markerState(status: MissionStatus): MarkerState {
  if (status === "skipped") return "missed";
  if (status === "dormant") return "upcoming";
  return status;
}

const toElement = (svg: string) =>
  new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;

interface MissionIconProps {
  kind: MarkerKind;
  status?: MissionStatus;
  /** Its first letter is drawn on the marker. */
  title?: string;
  className?: string;
}

/**
 * The marker of a mission, for the map and for lists. It says nothing to a
 * screen reader, so put the status in words next to it.
 */
export function MissionIcon({
  kind,
  status = "available",
  title = "",
  className,
}: MissionIconProps) {
  const [letter = ""] = title;
  const svg = markerSvg({ kind, state: markerState(status), letter });
  const draw = useCallback(
    (element: HTMLSpanElement | null) =>
      element?.replaceChildren(toElement(svg)),
    [svg],
  );
  return (
    <span
      ref={draw}
      aria-hidden
      className={cn("block size-11 flex-none *:size-full", className)}
    />
  );
}
