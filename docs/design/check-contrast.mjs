// node docs/design/check-contrast.mjs : fails if a pair is under its WCAG 2.2 minimum.
import { readFileSync } from "node:fs"; import { palettes } from "./build-map-styles.mjs";
const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8"); const t = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const kinds = ["kind-main", "kind-chore", "kind-exploration", "kind-suggestion", "route", "me", "danger", "warn"]; const rows = [];
for (const s of ["hud", "hud-raised", "hud-press"]) { for (const i of ["ink", "ink-soft"]) rows.push([`${i} on ${s}`, t[i], t[s], 4.5]); rows.push([`ink-faint on ${s}`, t["ink-faint"], t[s], s === "hud-press" ? 3 : 4.5]); for (const k of kinds) rows.push([`${k} on ${s}`, t[k], t[s], s === "hud-press" ? 3 : 4.5]); }
for (const k of kinds) rows.push([`ink-on-bright on ${k}`, t["ink-on-bright"], t[k], 4.5]);
for (const [n, p] of Object.entries(palettes)) { rows.push([`${n}: label halo`, p.label, p.halo, 4.5], [`${n}: soft label halo`, p.labelSoft, p.halo, 4.5], [`${n}: water label`, p.labelWater, p.waterDeep, n === "day" ? 3 : 4.5]);
  // Markers sit on a dark plate (--hud), so the plate must stand out from land, water and buildings, or its light rim must.
  for (const g of ["land", "water", "building", "park"]) rows.push([`${n}: marker plate or rim on ${g}`, ratio(t.hud, p[g]) >= ratio(t.ink, p[g]) ? t.hud : t.ink, p[g], 3]); }
let bad = 0; for (const [n, a, b, min] of rows) { const r = ratio(a, b); if (r < min) { bad++; console.log(`FAIL ${n}: ${r.toFixed(2)} < ${min}`); } }
console.log(`${rows.length} pairs, ${bad} failures, lowest ${Math.min(...rows.map((r) => ratio(r[1], r[2]))).toFixed(2)}`); process.exit(bad ? 1 : 0);
