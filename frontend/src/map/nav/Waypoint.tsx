import { distanceText } from "@/lib/format";
import { mapAtom } from "@/map/mapAtom";
import type { Coordinates } from "@/types/place/place";
import { useAtomValue } from "jotai";
import {
  Marker,
  type GeoJSONSource,
  type Map as MapLibreMap,
} from "maplibre-gl";
import { useEffect, useState } from "react";

const SOURCE = "blip-waypoint";
const EDGE = "blip-waypoint-edge";
const LINE = "blip-waypoint-line";

type Lng = [longitude: number, latitude: number];

const colour = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * Draws the line from `line[0]` to `line[1]`, or hides it with null. Adds what
 * is missing, and only updates the data after that. Waits for the style.
 */
export function ensureWaypoint(map: MapLibreMap, line: [Lng, Lng] | null) {
  if (!map.getStyle()) {
    map.once("style.load", () => ensureWaypoint(map, line));
    return;
  }
  const data = line
    ? {
        type: "Feature" as const,
        properties: {},
        geometry: { type: "LineString" as const, coordinates: line },
      }
    : { type: "FeatureCollection" as const, features: [] };

  const source = map.getSource<GeoJSONSource>(SOURCE);
  if (source) source.setData(data);
  else map.addSource(SOURCE, { type: "geojson", data });

  const layout = { "line-cap": "round", "line-join": "round" } as const;
  if (!map.getLayer(EDGE))
    map.addLayer({
      id: EDGE,
      type: "line",
      source: SOURCE,
      layout,
      paint: { "line-color": colour("--hud"), "line-width": 10 },
    });
  if (!map.getLayer(LINE))
    map.addLayer({
      id: LINE,
      type: "line",
      source: SOURCE,
      layout,
      paint: { "line-color": colour("--route"), "line-width": 6 },
    });
}

/** Takes the line and its source off the map, if the style is there. */
export function removeWaypoint(map: MapLibreMap) {
  if (!map.getStyle()) return;
  for (const id of [LINE, EDGE]) if (map.getLayer(id)) map.removeLayer(id);
  if (map.getSource(SOURCE)) map.removeSource(SOURCE);
}

/**
 * The waypoint line from the user to the place of the active mission, with
 * the distance on it. Nothing is drawn without a position and a place.
 */
export function Waypoint({
  from,
  to,
  distance,
}: {
  from: Coordinates | null;
  to: Coordinates | null;
  distance: number | null;
}) {
  const map = useAtomValue(mapAtom);
  const [marker] = useState(() => {
    const element = document.createElement("div");
    element.className = "wp z-2"; // above the haze
    element.setAttribute("aria-hidden", "true");
    return new Marker({ element });
  });

  const fromLat = from?.latitude;
  const fromLng = from?.longitude;
  const toLat = to?.latitude;
  const toLng = to?.longitude;

  // Only when the map changes or the component goes, not on every move.
  useEffect(() => {
    if (!map) return;
    return () => removeWaypoint(map);
  }, [map]);

  useEffect(() => {
    if (!map) return;
    const line: [Lng, Lng] | null =
      fromLat === undefined ||
      fromLng === undefined ||
      toLat === undefined ||
      toLng === undefined
        ? null
        : [
            [fromLng, fromLat],
            [toLng, toLat],
          ];
    ensureWaypoint(map, line);
  }, [map, fromLat, fromLng, toLat, toLng]);

  const drawn =
    fromLat !== undefined &&
    fromLng !== undefined &&
    toLat !== undefined &&
    toLng !== undefined &&
    distance !== null;
  useEffect(() => {
    if (!map || !drawn) return void marker.remove();
    const midLng = (fromLng + toLng) / 2;
    const midLat = (fromLat + toLat) / 2;
    marker.getElement().textContent = distanceText(distance);
    marker.setLngLat([midLng, midLat]).addTo(map);
    return () => void marker.remove();
  }, [map, marker, drawn, distance, fromLat, fromLng, toLat, toLng]);

  return null;
}
