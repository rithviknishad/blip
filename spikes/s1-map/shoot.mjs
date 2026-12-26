// node shoot.mjs <port> <engine> : screenshots every theme in parallel tabs
import { chromium, webkit } from "playwright"; const [port, engine] = [process.argv[2], process.argv[3]];
const b = engine === "webkit" ? await webkit.launch() : await chromium.launch({ args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const only = process.argv[4]?.split(","); const views = { "night-coast": "theme=night", "sunset-coast": "theme=sunset", "day-coast": "theme=day", "night-city": "theme=night&lng=76.2795&lat=9.9765&z=15&b=20", "day-flat": "theme=day&p=0&b=0&z=14", "night-ml": "theme=night&ml=1&p=0&b=0&z=13.2&lng=76.27&lat=9.965" };
await Promise.all(Object.entries(views).filter(([k]) => !only || only.includes(k)).map(async ([k, v]) => { const p = await c.newPage(); const log = []; p.on("console", m => m.type() === "error" && log.push(m.text())); p.on("pageerror", e => log.push(e.message));
  await p.goto(`http://127.0.0.1:${port}/?${v}`); const ok = await p.waitForFunction("window.__idle", null, { timeout: 25000 }).then(() => true, () => false);
  await p.screenshot({ path: `shots/${engine}-${k}.png` }); console.log(engine, k, ok ? "idle" : "NOT IDLE", [...log, ...(await p.evaluate("window.__errors??[]"))].slice(0, 2).join(" | ")); }));
await b.close();
