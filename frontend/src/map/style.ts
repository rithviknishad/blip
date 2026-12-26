import type { MapTheme } from "@/atoms/map";
import type { StyleSpecification } from "maplibre-gl";

/** The frozen styles in docs/design, one chunk each. */
const STYLES: Record<MapTheme, () => Promise<{ default: unknown }>> = {
  day: () => import("@design/map-day.json"),
  sunset: () => import("@design/map-sunset.json"),
  night: () => import("@design/map-night.json"),
};

/** The absolute address of a tile file. */
export const tilesAddress = (tilesUrl: string) =>
  new URL(tilesUrl, window.location.href).href;

/** The absolute `pmtiles://` address of a tile file. */
export function pmtilesUrl(tilesUrl: string) {
  return `pmtiles://${tilesAddress(tilesUrl)}`;
}

/** Puts the tile file into a style. Without one, only the land stays. */
export function applyTiles(
  style: StyleSpecification,
  tilesUrl: string | null | undefined,
): StyleSpecification {
  if (!tilesUrl) {
    return {
      ...style,
      sources: {},
      layers: style.layers.filter(({ type }) => type === "background"),
    };
  }
  const sources = Object.fromEntries(
    Object.entries(style.sources).map(([id, source]) => [
      id,
      "url" in source && source.url === "{TILES_URL}"
        ? { ...source, url: pmtilesUrl(tilesUrl) }
        : source,
    ]),
  );
  return { ...style, sources };
}

/** Sources and layers that the app adds to the map have IDs that start so. */
export const OWN_PREFIX = "blip-";

/**
 * Carries the app's own sources and layers over to the next theme. MapLibre
 * would drop them, because they are not in the new style.
 */
export function keepOwnLayers(
  previous: StyleSpecification | undefined,
  next: StyleSpecification,
): StyleSpecification {
  if (!previous) return next;
  const own = Object.entries(previous.sources).filter(([id]) =>
    id.startsWith(OWN_PREFIX),
  );
  return {
    ...next,
    sources: { ...next.sources, ...Object.fromEntries(own) },
    layers: [
      ...next.layers,
      ...previous.layers.filter(({ id }) => id.startsWith(OWN_PREFIX)),
    ],
  };
}

export async function loadStyle(
  theme: MapTheme,
  tilesUrl: string | null | undefined,
) {
  const { default: style } = await STYLES[theme]();
  return applyTiles(style as StyleSpecification, tilesUrl);
}
