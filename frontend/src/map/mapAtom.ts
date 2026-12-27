import type { MapInsets } from "@/atoms/map";
import type { Coordinates } from "@/types/place/place";
import { atom } from "jotai";
import type { Map as MapLibreMap } from "maplibre-gl";

/** The one live map. Null until it is on screen. */
export const mapAtom = atom<MapLibreMap | null>(null);

/**
 * Another object each time that other ground is unlocked. Null until the map knows
 * what is, so that nobody takes it for locked before.
 */
export const groundAtom = atom<object | null>(null);

/** The tilt the map opens with. */
export const MAP_PITCH = 60;

/** A pin is taller than half of what a high sheet leaves of the map. Pixels. */
const PIN_ROOM = 72;
const FLIGHT_MS = 900;
const prefersStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Frames the part of the map that no panel covers. With a position, that spot
 * goes to the middle of it, with some room above for its pin.
 */
export function frameMap(
  map: MapLibreMap,
  insets: MapInsets,
  position?: Coordinates,
  {
    minZoom = 15.5,
    zoom = Math.max(map.getZoom(), minZoom),
    room = insets.bottom ? PIN_ROOM : 0,
  } = {},
) {
  map.easeTo({
    ...(position && {
      center: [position.longitude, position.latitude],
      zoom,
    }),
    padding: { top: position ? room : 0, right: 0, ...insets },
    duration: prefersStill() ? 0 : FLIGHT_MS,
  });
}
