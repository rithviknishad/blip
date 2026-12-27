/** The line to the active mission, as layers of the map. */
import type { Drawn } from "@/map/route/guide";
import { firstName, OWN_PREFIX } from "@/map/style";
import type { MultiLineString } from "geojson";
import type {
  ExpressionSpecification,
  GeoJSONSource,
  LineLayerSpecification,
  Map as MapLibreMap,
} from "maplibre-gl";

/** The line along the streets. */
export const SOURCE = `${OWN_PREFIX}waypoint`;
/** The bits from a street to the user and to the goal. */
const DOTS = `${SOURCE}-dots`;
/** A new line runs from the user to the goal in this time. */
export const DRAW_MS = 600;
/** The front of the line is hot while it runs, over this share of the whole. */
const TIP = 0.12;

const colour = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** A width at zoom 10, 14, 17 and 20, where a street is as wide as the screen. */
const width = (...at: [number, number, number, number]) =>
  [
    "interpolate",
    ["linear"],
    ["zoom"],
    ...[10, 14, 17, 20].flatMap((zoom, i) => [zoom, at[i]!]),
  ] as ExpressionSpecification;

interface Part {
  id: string;
  source: string;
  colour: string;
  paint: LineLayerSpecification["paint"];
}

/** From the lowest to the highest. */
const PARTS: readonly Part[] = [
  {
    id: `${SOURCE}-glow`,
    source: SOURCE,
    colour: "--route",
    paint: {
      "line-width": width(22, 32, 44, 62),
      "line-blur": width(17, 25, 34, 48),
      "line-opacity": 0.55,
    },
  },
  {
    id: DOTS,
    source: DOTS,
    colour: "--route",
    paint: { "line-width": width(4, 6, 8, 12), "line-dasharray": [0, 2] },
  },
  {
    id: `${SOURCE}-edge`,
    source: SOURCE,
    colour: "--hud",
    paint: { "line-width": width(7.5, 11, 15.5, 24) },
  },
  {
    id: `${SOURCE}-line`,
    source: SOURCE,
    colour: "--route",
    paint: { "line-width": width(5, 8, 12, 20) },
  },
];

/** A map can draw a line only from one spot to another one. */
const linesOf = (...lines: Drawn["way"][]): MultiLineString => ({
  type: "MultiLineString",
  coordinates: lines.filter(({ length }) => length > 1),
});

/** Puts a line on the map, or takes it off with null. The style must be there. */
export function putLine(map: MapLibreMap, drawn: Drawn | null) {
  const way = linesOf(drawn?.way ?? []);
  const dots = linesOf(drawn?.toStreet ?? [], drawn?.fromStreet ?? []);
  const source = map.getSource<GeoJSONSource>(SOURCE);
  if (source) {
    source.setData(way);
    map.getSource<GeoJSONSource>(DOTS)?.setData(dots);
    return;
  }
  // The metrics tell the front of a new line how far along it is. With them, dots
  // would run together, so these have a source of their own.
  map.addSource(SOURCE, {
    type: "geojson",
    data: way,
    lineMetrics: true,
    tolerance: 0.2,
  });
  map.addSource(DOTS, { type: "geojson", data: dots });
  putLayers(map);
}

/** Over the streets and the mist, and under the names. */
export function putLayers(map: MapLibreMap) {
  if (!map.getSource(SOURCE)) return;
  const names = firstName(map.getStyle().layers);
  for (const { id, source, colour: name, paint } of PARTS) {
    if (map.getLayer(id)) map.moveLayer(id, names);
    else
      map.addLayer(
        {
          id,
          type: "line",
          source,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": colour(name), ...paint },
        },
        names,
      );
  }
}

export function removeLine(map: MapLibreMap) {
  if (!map.getStyle()) return;
  for (const { id } of PARTS) if (map.getLayer(id)) map.removeLayer(id);
  for (const id of [SOURCE, DOTS]) if (map.getSource(id)) map.removeSource(id);
}

/** Shows the line up to this share of it, with a hot tip. All of it with 1. */
export function showUpTo(map: MapLibreMap, share: number) {
  // The tip cools down on the last part, so that nothing blinks at the goal.
  const tipLength = TIP * Math.min(share, 4 * (1 - share));
  for (const { id, source, colour: name } of PARTS) {
    if (source === DOTS || !map.getLayer(id)) continue;
    const head = Math.min(0.999, Math.max(0.002, share));
    const body = colour(name);
    const tip = name === "--route" ? colour("--ink") : body;
    const gradient: ExpressionSpecification = [
      "interpolate",
      ["linear"],
      ["line-progress"],
      0,
      body,
      Math.max(0.001, head - tipLength - 0.0005),
      body,
      head,
      tip,
      head + 0.0005,
      "transparent",
    ];
    map.setPaintProperty(id, "line-gradient", share < 1 ? gradient : undefined);
  }
  if (map.getLayer(DOTS))
    map.setPaintProperty(DOTS, "line-opacity", share < 1 ? 0 : 1);
}
