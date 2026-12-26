import type { Coordinates } from "@/types/place/place";
import { Marker, type Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Renders React content at a position on the map. Copied from PlacePins. */
export function MapMarker({
  map,
  position: { latitude, longitude },
  anchor,
  offset,
  children,
}: {
  map: MapLibreMap;
  position: Coordinates;
  anchor: "center" | "bottom";
  offset: [number, number];
  children: ReactNode;
}) {
  const [element] = useState(() => {
    const div = document.createElement("div");
    div.className = "z-2"; // above the haze
    return div;
  });
  const [marker] = useState(
    () =>
      new Marker({
        element,
        anchor,
        offset,
      }),
  );
  const [offsetX, offsetY] = offset;
  useEffect(() => {
    marker.setLngLat([longitude, latitude]);
  }, [marker, latitude, longitude]);
  useEffect(() => {
    marker.setOffset([offsetX, offsetY]);
  }, [marker, offsetX, offsetY]);
  useEffect(() => {
    marker.addTo(map);
    // The list offers the same places to a keyboard and a screen reader, and
    // MapLibre's own role and label would say "Map marker" for each.
    for (const name of ["role", "aria-label", "tabindex"])
      element.removeAttribute(name);
    element.setAttribute("aria-hidden", "true");
    return () => void marker.remove();
  }, [marker, map, element]);
  return createPortal(children, element);
}
