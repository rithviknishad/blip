import type { DevicePosition } from "@/lib/geolocation";
import { mapAtom } from "@/map/mapAtom";
import { useAtomValue } from "jotai";
import { Marker } from "maplibre-gl";
import { useEffect, useState } from "react";

/** The dot where the user stands. Hidden from screen readers. */
export function Me({ position }: { position: DevicePosition | null }) {
  const map = useAtomValue(mapAtom);
  const [marker] = useState(() => {
    const element = document.createElement("div");
    element.className = "me z-2"; // above the haze
    element.setAttribute("aria-hidden", "true");
    element.append(document.createElement("i"));
    return new Marker({ element });
  });
  const latitude = position?.latitude;
  const longitude = position?.longitude;

  useEffect(() => {
    if (!map || latitude === undefined || longitude === undefined)
      return void marker.remove();
    marker.setLngLat([longitude, latitude]).addTo(map);
    return () => void marker.remove();
  }, [map, marker, latitude, longitude]);

  return null;
}
