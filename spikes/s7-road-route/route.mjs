// Throwaway: a road route out of the map file itself. node route.mjs <file.pmtiles>
import { openSync, readSync } from "node:fs"; import { createRequire } from "node:module"; import { join } from "node:path";
const R = createRequire(join(import.meta.dirname, "../../frontend/package.json"));
const { PMTiles } = await import(R.resolve("pmtiles").replace("cjs/index.cjs", "esm/index.js")), { VectorTile } = await import(R.resolve("@mapbox/vector-tile")), pbf = await import(R.resolve("pbf")); const Pbf = pbf.default ?? pbf.PbfReader;
class File { constructor(p) { this.fd = openSync(p); this.p = p; } getKey() { return this.p; } async getBytes(o, l) { const b = Buffer.alloc(l), n = readSync(this.fd, b, 0, l, o); return { data: b.buffer.slice(b.byteOffset, b.byteOffset + n) }; } }
const Z = 15, E = 4096, W = 2 ** Z * E;
const px = ([lat, lon]) => [((lon + 180) / 360) * W, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * W];
const back = (x, y) => [(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / W))) * 180) / Math.PI, (x / W) * 360 - 180];
const SPEED = { highway: 25, major_road: 12, minor_road: 7, other: 5, path: 1.4, ferry: 5 }; // metres a second, by car; on foot all 1.4
const WALK = new Set(["major_road", "minor_road", "other", "path", "ferry"]), DRIVE = new Set(["highway", "major_road", "minor_road", "other", "ferry"]);
export async function graph(file, box, on) {
  const kinds = on === "foot" ? WALK : DRIVE, seg = []; let tiles = 0;
  for (let tx = Math.floor(box[0] / E); tx <= Math.floor(box[2] / E); tx++) for (let ty = Math.floor(box[1] / E); ty <= Math.floor(box[3] / E); ty++) {
    const t = await file.getZxy(Z, tx, ty); if (!t) continue; tiles++; const L = new VectorTile(new Pbf(new Uint8Array(t.data))).layers.roads; if (!L) continue;
    for (let i = 0; i < L.length; i++) { const f = L.feature(i), p = f.properties; if (!kinds.has(p.kind) || (on !== "foot" && p.kind_detail === "pedestrian") || p.access === "no" || p.access === "private") continue;
      const v = on === "foot" ? 1.4 : SPEED[p.kind], w = on === "foot" ? undefined : String(p.oneway ?? ""), one = w === "yes" || w === "1" || w === "true" ? 1 : w === "-1" || w === "reverse" ? -1 : 0, level = p.is_bridge ? 1 : p.is_tunnel ? -1 : 0;
      for (const line of f.loadGeometry()) for (let j = 1; j < line.length; j++) { const { x: ax, y: ay } = line[j - 1], { x: bx, y: by } = line[j], dx = bx - ax, dy = by - ay; let t0 = 0, t1 = 1, keep = true;
        for (const [q, r] of [[-dx, ax], [dx, E - ax], [-dy, ay], [dy, E - ay]]) { if (q === 0) { if (r < 0) keep = false; } else { const u = r / q; if (q < 0) t0 = Math.max(t0, u); else t1 = Math.min(t1, u); } }
        if (keep && t0 < t1) seg.push({ ax: tx * E + ax + t0 * dx, ay: ty * E + ay + t0 * dy, bx: tx * E + ax + t1 * dx, by: ty * E + ay + t1 * dy, v, one, level, ends: (j === 1 || t0 > 0 ? 1 : 0) | (j === line.length - 1 || t1 < 1 ? 2 : 0), cut: [] }); } } }
  // Join streets where they meet: a real crossing on the same level, or an end that touches another street.
  const G = 400, NEAR = 12, grid = new Map(); seg.forEach((s, i) => { for (let x = Math.floor((Math.min(s.ax, s.bx) - NEAR) / G); x <= Math.floor((Math.max(s.ax, s.bx) + NEAR) / G); x++) for (let y = Math.floor((Math.min(s.ay, s.by) - NEAR) / G); y <= Math.floor((Math.max(s.ay, s.by) + NEAR) / G); y++) { const k = x * 1e7 + y; (grid.get(k) ?? grid.set(k, []).get(k)).push(i); } });
  const touch = (s, x, y) => { const dx = s.bx - s.ax, dy = s.by - s.ay, q = dx * dx + dy * dy; if (!q) return; const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / q)), nx = s.ax + t * dx, ny = s.ay + t * dy; return Math.hypot(nx - x, ny - y) <= NEAR ? [t, nx, ny] : undefined; };
  for (const list of grid.values()) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) { const s = seg[list[a]], o = seg[list[b]];
    for (const [p, q] of [[s, o], [o, s]]) { if (p.ends & 1) { const h = touch(q, p.ax, p.ay); if (h) q.cut.push([h[0], p.ax, p.ay]); } if (p.ends & 2) { const h = touch(q, p.bx, p.by); if (h) q.cut.push([h[0], p.bx, p.by]); } }
    if (s.level !== o.level) continue; const rx = s.bx - s.ax, ry = s.by - s.ay, sx = o.bx - o.ax, sy = o.by - o.ay, d = rx * sy - ry * sx; if (Math.abs(d) < 1e-9) continue; const t = ((o.ax - s.ax) * sy - (o.ay - s.ay) * sx) / d, u = ((o.ax - s.ax) * ry - (o.ay - s.ay) * rx) / d;
    if (t > 0 && t < 1 && u > 0 && u < 1) { const x = s.ax + t * rx, y = s.ay + t * ry; s.cut.push([t, x, y]); o.cut.push([u, x, y]); } }
  // Points closer than about a metre are one point.
  const at = [], out = [], cellsOf = new Map(), Q = 6, node = (x, y) => { const cx = Math.floor(x / Q), cy = Math.floor(y / Q); for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) { const n = cellsOf.get(i * 1e8 + j); if (n !== undefined && Math.hypot(at[n][0] - x, at[n][1] - y) <= Q) return n; } const n = at.push([x, y]) - 1; out.push([]); cellsOf.set(cx * 1e8 + cy, n); return n; };
  for (const s of seg) { const pts = [[0, s.ax, s.ay], ...s.cut.sort((a, b) => a[0] - b[0]), [1, s.bx, s.by]]; let a = node(pts[0][1], pts[0][2]);
    for (let i = 1; i < pts.length; i++) { const b = node(pts[i][1], pts[i][2]); if (a === b) continue; const lat = back(...at[a])[0], m = (Math.hypot(at[a][0] - at[b][0], at[a][1] - at[b][1]) * 40075016 * Math.cos((lat * Math.PI) / 180)) / W; if (s.one >= 0) out[a].push([b, m, m / s.v]); if (s.one <= 0) out[b].push([a, m, m / s.v]); a = b; } }
  // The largest connected part. Start and goal are looked for only there.
  const part = new Int32Array(at.length).fill(-1), both = out.map(() => []); out.forEach((l, i) => l.forEach(([j]) => { both[i].push(j); both[j].push(i); })); let best = -1, size = 0; for (let i = 0; i < at.length; i++) { if (part[i] >= 0) continue; const st = [i]; part[i] = i; let c = 0; while (st.length) { const k = st.pop(); c++; for (const q of both[k]) if (part[q] < 0) { part[q] = i; st.push(q); } } if (c > size) { size = c; best = i; } }
  return { at, out, tiles, main: (i) => part[i] === best, share: size / at.length };
}
export function path({ at, out, main }, from, to, on) {
  const near = (p) => { let best = -1, d = Infinity; for (let i = 0; i < at.length; i++) { if (!main(i)) continue; const e = (at[i][0] - p[0]) ** 2 + (at[i][1] - p[1]) ** 2; if (e < d) { d = e; best = i; } } return best; };
  const s = near(from), g = near(to), cost = new Float64Array(at.length).fill(Infinity), prev = new Int32Array(at.length).fill(-1), len = new Float64Array(at.length), heap = [[0, s]]; const top = on === "foot" ? 1.4 : 25, mpp = (40075016 * Math.cos((back(...to)[0] * Math.PI) / 180)) / W; const h = (i) => (Math.hypot(at[i][0] - at[g][0], at[i][1] - at[g][1]) * mpp) / top;
  cost[s] = 0; let seen = 0; const done = new Uint8Array(at.length);
  while (heap.length) { const [, i] = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= heap[k][0]) break; [heap[c], heap[k]] = [heap[k], heap[c]]; k = c; } }
    if (done[i]) continue; done[i] = 1; seen++; if (i === g) break;
    for (const [j, m, sec] of out[i]) { const n = cost[i] + sec; if (n < cost[j]) { cost[j] = n; prev[j] = i; len[j] = len[i] + m; let k = heap.push([n + h(j), j]) - 1; while (k && heap[(k - 1) >> 1][0] > heap[k][0]) { const q = (k - 1) >> 1; [heap[q], heap[k]] = [heap[k], heap[q]]; k = q; } } } }
  return { metres: len[g], seen, found: cost[g] < Infinity };
}
const PAIRS = [["Notre-Dame", [48.853, 2.3499], "Sacré-Cœur", [48.8867, 2.3431]], ["Louvre", [48.8606, 2.3376], "Gare de Lyon", [48.8443, 2.3744]], ["Arc de Triomphe", [48.8738, 2.295], "Place de la Bastille", [48.8532, 2.3692]], ["Panthéon", [48.8462, 2.3464], "Parc de la Villette", [48.8938, 2.3903]], ["Place d'Italie", [48.8316, 2.3556], "Musée d'Orsay", [48.86, 2.3266]]];
const file = new PMTiles(new File(process.argv[2])); await file.getHeader();
for (const [an, a, bn, b] of PAIRS) for (const on of ["foot", "car"]) {
  const A = px(a), B = px(b), pad = 2 * E, box = [Math.min(A[0], B[0]) - pad, Math.min(A[1], B[1]) - pad, Math.max(A[0], B[0]) + pad, Math.max(A[1], B[1]) + pad], t0 = performance.now(), g = await graph(file, box, on), t1 = performance.now(), r = path(g, A, B, on), t2 = performance.now();
  const o = await (await fetch(`https://routing.openstreetmap.de/routed-${on}/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=false`, { headers: { "User-Agent": "road-route-experiment" } })).json().catch(() => null), ref = o?.routes?.[0]?.distance;
  console.log(`${an} to ${bn}, ${on}: ${r.found ? Math.round(r.metres) + " m" : "NOT FOUND"}, engine ${ref ? Math.round(ref) + " m" : "?"} (${ref && r.found ? (((r.metres - ref) / ref) * 100).toFixed(1) + "%" : "-"}); ${g.tiles} tiles, ${g.at.length} nodes, ${(g.share * 100).toFixed(0)}% joined, graph ${Math.round(t1 - t0)} ms, search ${Math.round(t2 - t1)} ms`); await new Promise((r) => setTimeout(r, 1100)); }
