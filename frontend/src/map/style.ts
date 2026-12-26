import type { MapTheme } from "@/atoms/map";
import type { StyleSpecification } from "maplibre-gl";

/** The frozen styles in docs/design, one chunk each. */
const STYLES: Record<MapTheme, () => Promise<{ default: unknown }>> = {
  day: () => import("@design/map-day.json"),
  sunset: () => import("@design/map-sunset.json"),
  night: () => import("@design/map-night.json"),
};

/** The absolute `pmtiles://` address of a tile file. */
export function pmtilesUrl(tilesUrl: string) {
  return `pmtiles://${new URL(tilesUrl, window.location.href).href}`;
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

export async function loadStyle(
  theme: MapTheme,
  tilesUrl: string | null | undefined,
) {
  const { default: style } = await STYLES[theme]();
  return applyTiles(style as StyleSpecification, tilesUrl);
}
