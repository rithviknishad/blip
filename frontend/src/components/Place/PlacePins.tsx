import { draftPositionAtom, mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { CategoryTile } from "@/components/Place/categories";
import { Pin } from "@/components/Place/Pin";
import { cn } from "@/lib/utils";
import { frameMap, mapAtom } from "@/map/mapAtom";
import type { Coordinates } from "@/types/place/place";
import { queries } from "@/Utils/request/queries";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { Marker, type Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/** Renders React content at a position on the map. */
function MapMarker({
  map,
  position: { latitude, longitude },
  anchor,
  children,
}: {
  map: MapLibreMap;
  position: Coordinates;
  anchor: "center" | "bottom";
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
        // The spot is the middle of a pin's foot, not its lower edge.
        offset: anchor === "bottom" ? [0, 4] : [0, 0],
      }),
  );
  useEffect(() => {
    marker.setLngLat([longitude, latitude]);
  }, [marker, latitude, longitude]);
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

/** All saved places on the live map, while the place book is open. */
export function PlacePins() {
  const map = useAtomValue(mapAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const picking = useAtomValue(pickingAtom);
  const draft = useAtomValue(draftPositionAtom);
  const navigate = useNavigate();
  const { placeId } = useParams({ strict: false });
  const { data: places = [] } = useQuery(queries.places());

  const open = places.find(({ id }) => id === placeId);
  const focus = draft ?? open;
  const latitude = focus?.latitude;
  const longitude = focus?.longitude;
  // While picking, the user moves the map.
  useEffect(() => {
    if (!map || picking) return;
    const spot =
      latitude === undefined || longitude === undefined
        ? undefined
        : { latitude, longitude };
    frameMap(map, insets, spot);
  }, [map, picking, latitude, longitude, insets]);

  useEffect(() => {
    if (!map) return;
    return () => frameMap(map, { left: 0, bottom: 0 });
  }, [map]);

  if (!map || picking) return null;
  return (
    <>
      {places
        .filter((place) => place !== open)
        .map((place) => (
          <MapMarker key={place.id} map={map} position={place} anchor="center">
            <button
              type="button"
              tabIndex={-1}
              onClick={() =>
                void navigate({
                  to: "/places/$placeId",
                  params: { placeId: place.id },
                })
              }
              className={cn("block", focus && "opacity-60")}
            >
              <CategoryTile
                category={place.category}
                className="bg-hud shadow-hud"
              />
            </button>
          </MapMarker>
        ))}
      {focus && (
        <MapMarker
          key={`${latitude},${longitude}`}
          map={map}
          position={focus}
          anchor="bottom"
        >
          <Pin category={open?.category} className="animate-drop" />
        </MapMarker>
      )}
    </>
  );
}
