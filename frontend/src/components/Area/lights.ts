/**
 * The streets of new ground light up while the mist over it breaks up. Loaded
 * only when it is needed, because it belongs to the map.
 */
import { cellBounds } from "@/map/areas";
import { OWN_PREFIX } from "@/map/style";
import { DETAIL_SOURCE } from "@/map/tiles";
import { whenDetailed } from "@/map/useUnlocked";
import type { Cell } from "@/types/area/area";
import type { Map as MapLibreMap } from "maplibre-gl";

const LIGHTS = `${OWN_PREFIX}lights`;
/** The mist, which the light shines through. */
const MIST = `${OWN_PREFIX}locked`;
/** The style's brightest street gives the light its colour. */
const BRIGHTEST = "highway-road";

const RISE_MS = 500;
const HOLD_MS = 450;
const FADE_MS = 1400;

const prefersStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const ground = (cells: readonly Cell[]) => ({
  type: "MultiPolygon" as const,
  coordinates: cells.map((cell) => {
    const { west, south, east, north } = cellBounds(cell);
    return [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ];
  }),
});

function shine(map: MapLibreMap, cells: readonly Cell[]) {
  if (!map.getLayer(MIST) || !map.getLayer(BRIGHTEST)) return () => {};
  const remove = () => {
    if (map.getLayer(LIGHTS)) map.removeLayer(LIGHTS);
  };
  remove();
  map.addLayer(
    {
      id: LIGHTS,
      type: "line",
      source: DETAIL_SOURCE,
      "source-layer": "roads",
      filter: [
        "all",
        [
          "in",
          ["get", "kind"],
          ["literal", ["highway", "major_road", "minor_road"]],
        ],
        // Not the streets that were there before.
        ["within", ground(cells)],
      ],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": map.getPaintProperty(BRIGHTEST, "line-color") as string,
        "line-width": [
          "interpolate",
          ["exponential", 1.6],
          ["zoom"],
          ...[9, 1.6, 12, 3, 15, 8, 18, 30],
        ],
        "line-blur": [
          "interpolate",
          ["exponential", 1.6],
          ["zoom"],
          ...[9, 1, 12, 2, 15, 6, 18, 22],
        ],
        "line-opacity": 0,
        "line-opacity-transition": { duration: RISE_MS, delay: 0 },
      },
    },
    MIST,
  );
  const timers = [
    setTimeout(() => map.setPaintProperty(LIGHTS, "line-opacity", 1), 0),
    setTimeout(() => {
      map.setPaintProperty(LIGHTS, "line-opacity-transition", {
        duration: FADE_MS,
        delay: 0,
      });
      map.setPaintProperty(LIGHTS, "line-opacity", 0);
    }, RISE_MS + HOLD_MS),
    setTimeout(remove, RISE_MS + HOLD_MS + FADE_MS + 100),
  ];
  return () => {
    timers.forEach(clearTimeout);
    remove();
  };
}

/**
 * Waits until the streets are there, as the mist does. Then it calls back, and
 * they shine. Returns how to stop.
 */
export function lightUp(
  map: MapLibreMap,
  cells: readonly Cell[],
  onOpen: () => void,
) {
  let stop = whenDetailed(map, () => {
    if (!prefersStill()) stop = shine(map, cells);
    onOpen();
  });
  return () => stop();
}
