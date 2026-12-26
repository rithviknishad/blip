// Prototype-only port of the written engine rules. Not the app's engine: packet 1A builds that from docs/contracts/engine-cases.json.
// Local wall-clock times are held as UTC milliseconds.
const DAY = 864e5; export const at = (d, t = "00:00") => Date.parse(`${d}T${t}:00Z`); export const dateOf = (ms) => new Date(ms).toISOString().slice(0, 10);
const plus = (d, n) => dateOf(at(d) + n * DAY), iso = (d) => new Date(at(d)).getUTCDay() || 7; export const isoDay = iso;
const pattern = (m, d) => { const r = m.recurrence, n = r.every ?? 1; if (d < m.starts_on || (m.ends_on && d > m.ends_on)) return false;
  if (r.type === "daily") return ((at(d) - at(m.starts_on)) / DAY) % n === 0;
  if (r.type === "weekly") { const w = (x) => at(x) - (iso(x) - 1) * DAY; return r.days.includes(iso(d)) && ((w(d) - w(m.starts_on)) / (7 * DAY)) % n === 0; }
  if (r.type === "monthly") { const [y, mo, da] = d.split("-").map(Number), [sy, sm] = m.starts_on.split("-").map(Number); return ((y - sy) * 12 + mo - sm) % n === 0 && da === Math.min(r.day_of_month, new Date(Date.UTC(y, mo, 0)).getUTCDate()); }
  return false; };
const over = (m, d) => (m.recurrence.type === "once" ? undefined : m.overrides.find((o) => o.date === d));
export const occurs = (m, d) => (m.recurrence.type === "once" ? d === m.starts_on : over(m, d) ? !over(m, d).cancelled : pattern(m, d));
export const windowOf = (m, d) => { const { window_start: s, window_end: e } = over(m, d) ?? m; const crosses = !!(s && e && e <= s); return { start: at(d, s ?? "00:00"), end: e ? at(crosses ? plus(d, 1) : d, e) : null, crosses, hasStart: !!s }; };
const lastEvent = (events, id, d) => { const undone = new Set(events.filter((e) => e.verb === "undone").map((e) => e.reverts)); return events.filter((e) => e.mission === id && e.occurrence_date === d && !undone.has(e.id) && ["started", "completed", "skipped"].includes(e.verb)).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1)).at(-1); };
const hours = (p, t) => p.opening_rules.flatMap((r) => [-1, 0, 1, 2, 3, 4, 5, 6, 7].map((n) => plus(dateOf(t), n)).filter((d) => r.days.includes(iso(d))).map((d) => [at(d, r.open), at(r.close <= r.open ? plus(d, 1) : d, r.close)]));
const isOpen = (p, t) => !p?.opening_rules.length || hours(p, t).some(([a, b]) => a <= t && t < b);
function derive(m, place, events, preds, now) {
  const today = dateOf(now), once = m.recurrence.type === "once"; let d = once ? m.starts_on : null;
  const out = (status, x = {}) => ({ status, reason: null, occurrence_date: d, starts_at: null, ends_at: null, unlocks_at: null, waiting_for: [], ...x });
  if (!once) { const y = plus(today, -1);
    if (occurs(m, y)) { const l = lastEvent(events, m.id, y), w = windowOf(m, y); if ((l?.verb === "started" && now - l.at < 216e5) || (w.crosses && now < w.end)) d = y; }
    if (!d && occurs(m, today)) d = today;
    if (!d) { let n = null; for (let i = 1; i < 400 && n === null; i++) if (occurs(m, plus(today, i))) n = windowOf(m, plus(today, i)).start; return out("dormant", { unlocks_at: n }); } }
  const w = windowOf(m, d); let end = w.end; if (once) end = m.due_on || w.end ? at(plus(m.due_on ?? d, w.crosses || !m.window_end ? 1 : 0), m.window_end ?? "00:00") : null;
  const t = { starts_at: w.start, ends_at: end }, l = lastEvent(events, m.id, d);
  if (l) return out({ completed: "done", skipped: "skipped", started: "active" }[l.verb], t);
  if (once && d > today) return out("dormant", { ...t, unlocks_at: w.start });
  if (!once && end && now >= end) return out("missed", t);
  const waiting = preds.filter((p) => (["upcoming", "available", "active", "locked", "overdue"].includes(p.status) || (p.status === "dormant" && p.type === "once")) && !(p.type !== "once" && end && p.starts_at !== null && p.starts_at >= end)).map((p) => p.id);
  if (waiting.length) return out("locked", { ...t, reason: "waiting_for", waiting_for: waiting });
  if (d === today && now < w.start) return out("upcoming", { ...t, unlocks_at: w.start });
  if (!isOpen(place, now)) return out("locked", { ...t, reason: "place_closed", unlocks_at: Math.min(...hours(place, now).map(([a]) => a).filter((a) => a > now)) });
  if (once && end && now >= end) return out("overdue", t);
  return out("available", t);
}
export function deriveWorld({ missions, places, events, now }) {
  const by = Object.fromEntries(missions.map((m) => [m.id, m])), pl = Object.fromEntries(places.map((p) => [p.id, p])), res = {};
  const go = (id) => (res[id] ??= derive(by[id], pl[by[id].place], events, by[id].after.filter((q) => by[q]).map((q) => ({ id: q, status: go(q).status, starts_at: go(q).starts_at, type: by[q].recurrence.type })), now));
  missions.forEach((m) => go(m.id)); return res;
}
