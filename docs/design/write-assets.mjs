// node docs/design/write-assets.mjs : writes the map style JSON and marker SVG files from their two sources.
import { mkdirSync, writeFileSync } from "node:fs";
import { buildStyle, palettes } from "./build-map-styles.mjs";
import { KINDS, STATES, markerSvg } from "./markers.mjs";
const put = (name, text) => writeFileSync(new URL(name, import.meta.url), text + "\n");
for (const theme of Object.keys(palettes)) put(`map-${theme}.json`, JSON.stringify(buildStyle(theme), null, 2));
mkdirSync(new URL("markers/", import.meta.url), { recursive: true });
let n = 0;
for (const kind of Object.keys(KINDS))
  for (const state of kind === "suggestion" ? ["available"] : STATES) { put(`markers/${kind}-${state}.svg`, markerSvg({ kind, state })); n++; }
console.log(`${Object.keys(palettes).length} map themes, ${n} markers`);
