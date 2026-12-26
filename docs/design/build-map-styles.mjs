// Generates map-day.json, map-sunset.json and map-night.json beside this file.
// Run: node docs/design/build-map-styles.mjs
// Tile schema: Protomaps basemap v4. The app replaces {TILES_URL} at load time.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

export const palettes = {
  night: {
    land: "#1B1430", landAlt: "#211839", water: "#0B3A4A", waterDeep: "#082C3B", shore: "#1FD3D0", shoreOpacity: 0.55,
    park: "#163A3A", sand: "#4A3550", institution: "#2A1D47",
    building: "#3A2A63", buildingTall: "#6A4BA8", buildingOpacity: 0.86,
    casing: "#120C22", path: "#4B3B78", minor: "#4A3A7A", medium: "#6B52AD", major: "#A889F0", highway: "#F3D6FF",
    glow: "#8A5CFF", glowOpacity: 0.5, rail: "#5D4A86", ferry: "#3FB8C4",
    label: "#F4ECFF", labelSoft: "#B9A9DD", labelWater: "#7FDDE2", halo: "#150E27",
    sky: "#0E0A1F", horizon: "#5B2E8C", fog: "#1B1430",
    light: { color: "#C9B3FF", intensity: 0.35 },
  },
  sunset: {
    land: "#4B2354", landAlt: "#55285C", water: "#174A6B", waterDeep: "#123B5A", shore: "#FFB27A", shoreOpacity: 0.7,
    park: "#2F5A5E", sand: "#C27A66", institution: "#5C2B63",
    building: "#8C4C94", buildingTall: "#E58BA0", buildingOpacity: 0.88,
    casing: "#331639", path: "#8C5280", minor: "#87497C", medium: "#B4648A", major: "#F09A7E", highway: "#FFE0B0",
    glow: "#FF7A66", glowOpacity: 0.5, rail: "#7E4A7C", ferry: "#8ED0E0",
    label: "#FFF3E6", labelSoft: "#F1C4C4", labelWater: "#BDE6F2", halo: "#33163B",
    sky: "#2E2A6B", horizon: "#FF8E63", fog: "#C2567A",
    light: { color: "#FFE3E8", intensity: 0.45 },
  },
  day: {
    land: "#FBEEDF", landAlt: "#F6E3D3", water: "#3FBFC6", waterDeep: "#2FAAB6", shore: "#FFFFFF", shoreOpacity: 0.9,
    park: "#B4DFA6", sand: "#FFDFA3", institution: "#F5DCE4",
    building: "#EFD0DA", buildingTall: "#D49BC4", buildingOpacity: 0.92,
    casing: "#DDB9C6", path: "#E7C9B8", minor: "#FFFFFF", medium: "#FFFFFF", major: "#FFC979", highway: "#FF9D5C",
    glow: "#FFB36B", glowOpacity: 0.0, rail: "#BE9FB6", ferry: "#E4FBFB",
    label: "#3A1E52", labelSoft: "#6B4A80", labelWater: "#0B4A57", halo: "#FFF7EE",
    sky: "#7FD6EA", horizon: "#FFE3BF", fog: "#FCEBD8",
    light: { color: "#FFFFFF", intensity: 0.4 },
  },
};

const zoomed = (...stops) => ["interpolate", ["exponential", 1.6], ["zoom"], ...stops];
const kind = (...k) => ["in", ["get", "kind"], ["literal", k]];
const name = ["coalesce", ["get", "name:en"], ["get", "name"]];
const DISPLAY = ["Barlow Condensed SemiBold"];
const BODY = ["Figtree Medium"];

export function buildStyle(theme) {
  const p = palettes[theme];
  const src = { source: "base" };
  const line = (id, filter, color, width, extra = {}) => ({
    id, type: "line", ...src, "source-layer": "roads", filter,
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": color, "line-width": width, ...extra },
  });
  const minor = ["all", kind("minor_road"), ["!=", ["get", "kind_detail"], "service"]];
  const service = ["all", kind("minor_road"), ["==", ["get", "kind_detail"], "service"]];
  const secondary = ["all", kind("major_road"), ["in", ["get", "kind_detail"], ["literal", ["secondary", "tertiary", "secondary_link", "tertiary_link"]]]];
  const primary = ["all", kind("major_road"), ["!", ["in", ["get", "kind_detail"], ["literal", ["secondary", "tertiary", "secondary_link", "tertiary_link"]]]]];
  const highway = kind("highway");
  const W = {
    service: zoomed(14, 0.4, 16, 2, 18, 7, 20, 22),
    minor: zoomed(12, 0.4, 14, 1.4, 16, 5.5, 18, 17, 20, 50),
    medium: zoomed(10, 0.6, 13, 2, 16, 9, 18, 26, 20, 74),
    major: zoomed(8, 0.6, 12, 2.4, 14, 4.6, 16, 12, 18, 34, 20, 90),
    highway: zoomed(6, 0.8, 10, 2, 13, 4.6, 16, 15, 18, 42, 20, 110),
  };
  const grow = (w, by) => [...w.slice(0, 3), ...w.slice(3).map((v, i) => (i % 2 ? v + by * Math.min(1, v / 3) * 1.6 : v))];

  return {
    version: 8,
    name: `Blip ${theme}`,
    metadata: { "blip:theme": theme, "blip:schema": "protomaps-v4" },
    sources: { base: { type: "vector", url: "{TILES_URL}", attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a>' } },
    sky: { "sky-color": p.sky, "horizon-color": p.horizon, "fog-color": p.fog, "sky-horizon-blend": 0.7, "horizon-fog-blend": 0.75, "fog-ground-blend": 0.55 },
    light: { anchor: "viewport", position: [1.3, 210, 45], ...p.light },
    layers: [
      { id: "land", type: "background", paint: { "background-color": p.land } },
      { id: "earth", type: "fill", ...src, "source-layer": "earth", paint: { "fill-color": p.land } },
      { id: "landuse-soft", type: "fill", ...src, "source-layer": "landuse", filter: kind("residential", "neighbourhood", "pedestrian", "commercial", "industrial", "railway"), paint: { "fill-color": p.landAlt } },
      { id: "landuse-institution", type: "fill", ...src, "source-layer": "landuse", filter: kind("hospital", "school", "university", "college", "aerodrome", "naval_base", "military"), paint: { "fill-color": p.institution } },
      { id: "landuse-sand", type: "fill", ...src, "source-layer": "landuse", filter: kind("beach", "sand"), paint: { "fill-color": p.sand } },
      { id: "landuse-park", type: "fill", ...src, "source-layer": "landuse", filter: kind("park", "garden", "forest", "wood", "grass", "grassland", "nature_reserve", "national_park", "recreation_ground", "pitch", "playground", "golf_course", "cemetery", "wetland", "scrub", "meadow", "farmland", "zoo"), paint: { "fill-color": p.park, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0.4, 13, 0.85] } },
      { id: "shore-glow", type: "line", ...src, "source-layer": "water", filter: ["==", ["geometry-type"], "Polygon"], paint: { "line-color": p.shore, "line-opacity": ["interpolate", ["linear"], ["zoom"], 9, 0, 12, p.shoreOpacity * 0.6, 15, p.shoreOpacity], "line-width": zoomed(10, 1, 14, 5, 17, 16), "line-blur": zoomed(10, 1, 14, 5, 17, 14) } },
      { id: "water", type: "fill", ...src, "source-layer": "water", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": ["interpolate", ["linear"], ["zoom"], 8, p.waterDeep, 14, p.water] } },
      { id: "water-line", type: "line", ...src, "source-layer": "water", filter: ["==", ["geometry-type"], "LineString"], paint: { "line-color": p.water, "line-width": zoomed(11, 0.6, 15, 3, 18, 12) } },
      { id: "shore", type: "line", ...src, "source-layer": "water", minzoom: 12, filter: ["==", ["geometry-type"], "Polygon"], paint: { "line-color": p.shore, "line-opacity": p.shoreOpacity, "line-width": zoomed(12, 0.4, 16, 1.6) } },
      line("ferry", kind("ferry"), p.ferry, zoomed(11, 0.8, 16, 2.4), { "line-dasharray": [1.5, 2.5], "line-opacity": 0.8 }),
      line("path", kind("path"), p.path, zoomed(14, 0.4, 17, 2.2), { "line-dasharray": [2, 1.4], "line-opacity": 0.8 }),
      line("service-road", service, p.minor, W.service, { "line-opacity": 0.75 }),
      line("minor-casing", minor, p.casing, grow(W.minor, 1.4)),
      line("medium-casing", secondary, p.casing, grow(W.medium, 1.8)),
      line("major-casing", primary, p.casing, grow(W.major, 2.2)),
      line("highway-casing", highway, p.casing, grow(W.highway, 2.4)),
      line("major-glow", ["any", primary, highway], p.glow, zoomed(9, 3, 13, 12, 16, 34, 18, 80), { "line-blur": zoomed(9, 3, 13, 10, 16, 28, 18, 64), "line-opacity": p.glowOpacity }),
      line("minor-road", minor, p.minor, W.minor),
      line("medium-road", secondary, p.medium, W.medium),
      line("major-road", primary, p.major, W.major),
      line("highway-road", highway, p.highway, W.highway),
      line("rail", kind("rail"), p.rail, zoomed(11, 0.8, 16, 3), { "line-dasharray": [3, 1.2] }),
      { id: "buildings", type: "fill-extrusion", ...src, "source-layer": "buildings", minzoom: 14, filter: kind("building", "building_part"),
        paint: {
          "fill-extrusion-color": ["interpolate", ["linear"], ["coalesce", ["get", "height"], 6], 4, p.building, 60, p.buildingTall],
          "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 14, 0, 15.2, ["coalesce", ["get", "height"], 7]],
          "fill-extrusion-base": ["interpolate", ["linear"], ["zoom"], 14, 0, 15.2, ["coalesce", ["get", "min_height"], 0]],
          "fill-extrusion-opacity": p.buildingOpacity, "fill-extrusion-vertical-gradient": true,
        } },
      { id: "road-label", type: "symbol", ...src, "source-layer": "roads", minzoom: 14.5, filter: ["any", kind("highway"), kind("major_road"), ["all", minor, [">=", ["zoom"], 16]]],
        layout: { "symbol-placement": "line", "symbol-spacing": 320, "text-field": name, "text-font": BODY, "text-size": ["interpolate", ["linear"], ["zoom"], 14, 10, 18, 14], "text-max-angle": 30 },
        paint: { "text-color": p.labelSoft, "text-halo-color": p.halo, "text-halo-width": 1.6 } },
      { id: "water-label", type: "symbol", ...src, "source-layer": "water", minzoom: 10, filter: ["all", ["has", "name"], ["==", ["geometry-type"], "Point"]],
        layout: { "text-field": name, "text-font": DISPLAY, "text-size": 15, "text-letter-spacing": 0.18, "text-max-width": 8 },
        paint: { "text-color": p.labelWater, "text-halo-color": p.waterDeep, "text-halo-width": 1 } },
      { id: "landmark-label", type: "symbol", ...src, "source-layer": "pois", minzoom: 14.5, filter: kind("park", "attraction", "museum", "beach", "station", "ferry_terminal", "stadium", "zoo", "theatre", "marketplace", "hospital", "university"),
        layout: { "text-field": name, "text-font": BODY, "text-size": 11.5, "text-max-width": 8, "text-padding": 14, "symbol-sort-key": ["coalesce", ["get", "min_zoom"], 20] },
        paint: { "text-color": p.labelSoft, "text-halo-color": p.halo, "text-halo-width": 1.4 } },
      { id: "district-label", type: "symbol", ...src, "source-layer": "places", minzoom: 11, maxzoom: 17, filter: kind("neighbourhood", "macrohood"),
        layout: { "text-field": name, "text-font": DISPLAY, "text-transform": "uppercase", "text-letter-spacing": 0.22, "text-size": ["interpolate", ["linear"], ["zoom"], 11, 11, 15, 20], "text-max-width": 7, "text-padding": 10 },
        paint: { "text-color": p.label, "text-opacity": 0.86, "text-halo-color": p.halo, "text-halo-width": 1.8 } },
      { id: "city-label", type: "symbol", ...src, "source-layer": "places", maxzoom: 13, filter: kind("locality"),
        layout: { "text-field": name, "text-font": DISPLAY, "text-transform": "uppercase", "text-letter-spacing": 0.12, "text-size": ["interpolate", ["linear"], ["zoom"], 5, 12, 12, 28], "symbol-sort-key": ["get", "sort_rank"] },
        paint: { "text-color": p.label, "text-halo-color": p.halo, "text-halo-width": 2 } },
    ],
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const theme of Object.keys(palettes)) {
    const out = join(here, `map-${theme}.json`);
    writeFileSync(out, JSON.stringify(buildStyle(theme), null, 2) + "\n");
    console.log("wrote", out);
  }
}
