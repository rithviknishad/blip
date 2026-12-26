// node engine.check.mjs : a second implementation of the rules must agree with every contract case.
import { readFileSync } from "node:fs"; import { deriveWorld } from "./engine.mjs";
const read = (f) => JSON.parse(readFileSync(new URL(`../../contracts/${f}`, import.meta.url))); const world = read("sample-world.json"), { cases } = read("engine-cases.json");
const local = (t, tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(t)).map((x) => [x.type, x.value])); return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`); };
let bad = 0; for (const c of cases) { const patch = (l, p) => l.map((x) => ({ ...x, ...(p[x.key] ?? {}), id: x.key }));
  const r = deriveWorld({ missions: patch(world.missions, c.mission_patches), places: patch(world.places, c.place_patches), now: local(c.now, c.timezone), events: c.events.map((e) => ({ ...e, at: local(e.occurred_at, c.timezone) })) })[c.mission];
  const got = { ...r, ...Object.fromEntries(["starts_at", "ends_at", "unlocks_at"].map((k) => [k, r[k] === null ? null : new Date(r[k]).toISOString().slice(0, 16)])) };
  for (const k of Object.keys(c.expect)) if (JSON.stringify(got[k]) !== JSON.stringify(c.expect[k])) { bad++; console.log(`#${c.id} ${c.title}: ${k} want ${JSON.stringify(c.expect[k])} got ${JSON.stringify(got[k])}`); } }
console.log(`${cases.length} cases, ${bad} mismatches`); process.exit(bad ? 1 : 0);
