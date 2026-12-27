import type { MapTheme } from "@/atoms/map";
import { addressOf, DETAIL_SOURCE, WORLD_SOURCE } from "@/map/tiles";
import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

/** The frozen styles in docs/design, one chunk each. */
const STYLES: Record<MapTheme, () => Promise<{ default: unknown }>> = {
  day: () => import("@design/map-day.json"),
  sunset: () => import("@design/map-sunset.json"),
  night: () => import("@design/map-night.json"),
};

/** Sources and layers that the app adds to the map have IDs that start so. */
export const OWN_PREFIX = "blip-";

const zoomed = (...stops: number[]) => [
  "interpolate",
  ["linear"],
  ["zoom"],
  ...stops,
];
/**
 * The world's roads are drawn for zoom 5. Close up they are only roughly where
 * they really are, so they stay thin there and fade.
 */
const COARSE_ROAD = {
  "line-width": zoomed(3, 0.6, 6, 1, 10, 2, 14, 2.6),
  "line-opacity": zoomed(11, 1, 14, 0.5),
};
/** The few layers that the world has, and what is different in them. */
const WORLD_LAYERS: Record<string, object> = {
  earth: {},
  "landuse-park": {},
  water: {},
  shore: { "line-width": zoomed(0, 0.5, 6, 1.2, 12, 2), "line-blur": 0.5 },
  "major-road": COARSE_ROAD,
  "highway-road": COARSE_ROAD,
  "city-label": {},
};

const isName = ({ type }: LayerSpecification) => type === "symbol";

/** The first layer with names, which are never dimmed. */
export const firstName = (layers: readonly LayerSpecification[]) =>
  layers.find(isName)?.id;

/** The same layers once more, drawn from the world. */
const worldLayers = (style: StyleSpecification) =>
  style.layers
    .filter(({ id }) => id in WORLD_LAYERS)
    .map((layer) => {
      const { maxzoom: _maxzoom, minzoom: _minzoom, ...rest } = layer;
      return {
        ...rest,
        id: `${WORLD_SOURCE}-${layer.id}`,
        source: WORLD_SOURCE,
        paint: { ...layer.paint, ...WORLD_LAYERS[layer.id] },
      } as LayerSpecification;
    });

/**
 * Lays the world under a style: its ground below all detail, and its names with
 * the other names. Each source gives nothing where the other one has the say.
 */
export function onTheWorld(style: StyleSpecification): StyleSpecification {
  const world = worldLayers(style);
  const land = style.layers.filter(({ type }) => type === "background");
  const detail = style.layers.filter(({ type }) => type !== "background");
  const { attribution } = style.sources[DETAIL_SOURCE] as {
    attribution?: string;
  };
  return {
    ...style,
    sources: {
      [WORLD_SOURCE]: { type: "vector", url: addressOf(WORLD_SOURCE) },
      [DETAIL_SOURCE]: {
        type: "vector",
        url: addressOf(DETAIL_SOURCE),
        attribution,
      },
    },
    layers: [
      ...land,
      ...world.filter((layer) => !isName(layer)),
      ...detail,
      ...world.filter(isName),
    ],
  };
}

/**
 * Carries the app's own sources and layers over to the next theme. MapLibre
 * would drop them, because they are not in the new style. The world is in it.
 */
export function keepOwnLayers(
  previous: StyleSpecification | undefined,
  next: StyleSpecification,
): StyleSpecification {
  if (!previous) return next;
  const own = Object.entries(previous.sources).filter(
    ([id]) => id.startsWith(OWN_PREFIX) && !(id in next.sources),
  );
  const known = new Set(next.layers.map(({ id }) => id));
  const kept = previous.layers.filter(
    ({ id }) => id.startsWith(OWN_PREFIX) && !known.has(id),
  );
  // They stay where they were: over the ground, and under the names.
  const names = next.layers.findIndex(isName);
  const under = names < 0 ? next.layers.length : names;
  return {
    ...next,
    sources: { ...next.sources, ...Object.fromEntries(own) },
    layers: [
      ...next.layers.slice(0, under),
      ...kept,
      ...next.layers.slice(under),
    ],
  };
}

export async function loadStyle(theme: MapTheme) {
  const { default: style } = await STYLES[theme]();
  return onTheWorld(style as StyleSpecification);
}
