// Throwaway: pictures and numbers. node shoot.mjs <port> <out>
import { createRequire } from "node:module"; import { join } from "node:path";
const { webkit, chromium } = createRequire(join(import.meta.dirname, "../../frontend/package.json"))("@playwright/test");
const [port, out] = process.argv.slice(2), P = [48.857, 2.35];
const shots = [["world", { zoom: 1.6, center: [10, 30], pitch: 0 }], ["country", { zoom: 5, center: [2.35, 47.5], pitch: 0 }], ["region", { zoom: 8, center: [2.35, 48.857], pitch: 0 }], ["edge", { zoom: 11, center: [2.46, 48.92], pitch: 45 }], ["inside", { zoom: 15.3, center: [2.35, 48.857], pitch: 60 }], ["locked-city", { zoom: 11, center: [4.84, 45.76], pitch: 0 }], ["locked-coast", { zoom: 10, center: [-1.6, 48.65], pitch: 0 }], ["locked-street", { zoom: 16, center: [4.84, 45.76], pitch: 45 }]];
await Promise.all([[webkit, "webkit", 6, "day"], [webkit, "webkit", 5, "day"], [chromium, "chromium", 6, "night"]].map(async ([kind, name, w, theme]) => {
  const b = await kind.launch(), p = await b.newPage({ viewport: { width: 390, height: 640 }, deviceScaleFactor: 2 });
  p.on("console", (m) => m.type() === "error" && !/locked/.test(m.text()) && console.log(name, "console", m.text().slice(0, 160)));
  await p.goto(`http://127.0.0.1:${port}/?world=${w}&theme=${theme}`); await p.waitForFunction(() => window.ready, null, { timeout: 30000 });
  await p.evaluate(([a, c]) => window.unlock("paris", a, c), P);
  for (const [n, o] of shots) { const r = await p.evaluate((x) => window.go(x), o);
    // Bare background: no polygon of the map under a point.
    const bare = await p.evaluate(() => { let n = 0, all = 0; for (let x = 20; x < innerWidth; x += 50) for (let y = 120; y < innerHeight; y += 50) { all++; if (!map.queryRenderedFeatures([x, y]).some((f) => /(earth|water)$/.test(f.layer.id))) n++; } return `${n}/${all}`; });
    console.log(`${name} z0-${w} ${theme} ${n}: ${r}, bare points ${bare}`); await p.screenshot({ path: `${out}/${name}-w${w}-${n}.png` }); }
  console.log(name, w, JSON.stringify(await p.evaluate(() => window.log))); await b.close(); }));
