// Scripted stand-in for the AI. It understands the kinds of sentence in the examples, and asks when unsure. No network, no model.
import { at, dateOf, isoDay } from "./engine.mjs";
const DAY = 864e5, WD = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], plus = (d, n) => dateOf(at(d) + n * DAY);
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, noon: 12 };
const T = "(\\d{1,2})(?::(\\d{2}))?\\s*(am|pm)?", W = Object.keys(NUM).join("|");
function clock(s, guessPm = true) { const m = new RegExp(`^(?:${T}|(${W})\\s*(am|pm)?)$`, "i").exec(s.trim()); if (!m) return null; let h = m[1] ? +m[1] : NUM[m[4].toLowerCase()]; const mer = (m[3] ?? m[5])?.toLowerCase(); if (h > 24) return null; if (mer === "pm" && h < 12) h += 12; else if (mer === "am" && h === 12) h = 0; else if (!mer && !m[2] && guessPm && h < 7) h += 12; return `${String(h % 24).padStart(2, "0")}:${m[2] ?? "00"}`; }
const nextDay = (today, i) => { let d = today; while (isoDay(d) !== i) d = plus(d, 1); return d; };
const dayOf = (s, today) => { const l = s.toLowerCase(); if (/tomorrow|നാളെ/.test(l)) return plus(today, 1); if (/tonight|today|ഇന്ന്/.test(l)) return today; const w = WD.findIndex((x) => new RegExp(`\\b${x}[a-z]*\\b`).test(l)); return w < 0 ? null : nextDay(today, w + 1); };
export function roster(text, today) { // "Tuesday 7:15, Wednesday off, Thursday and Friday 2 pm"
  const days = []; let open = []; const re = new RegExp(`\\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\\b(?:\\s*(?:to|-|–)\\s*(mon|tue|wed|thu|fri|sat|sun)[a-z]*\\b)?|\\boff\\b|\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)?`, "gi");
  for (const m of text.matchAll(re)) { if (m[1]) { const a = WD.indexOf(m[1].toLowerCase()), b = m[2] ? WD.indexOf(m[2].toLowerCase()) : a; for (let i = a; ; i = (i + 1) % 7) { open.push(nextDay(today, i + 1)); if (i === b) break; } }
    else if (open.length) { const off = /off/i.test(m[0]), s = off ? null : clock(m[0], false); if (off || s) { days.push(...open.map((date) => ({ date, window_start: s, window_end: null, cancelled: off }))); open = []; } } }
  return days.sort((a, b) => a.date.localeCompare(b.date)); }
const title = (s) => { const t = s.replace(/\s+/g, " ").replace(/^[\s,.]+|[\s,.]+$/g, ""); return t.charAt(0).toUpperCase() + t.slice(1); };
export function interpret(text, { missions, places, status, now, distance }) {
  const today = dateOf(now), low = text.toLowerCase().trim(), say = (reply, commands = [], question = null, options = []) => ({ reply, commands, question, options });
  const find = (s) => missions.find((m) => m.title.toLowerCase().split(/\W+/).some((w) => w.length > 3 && !["open", "find", "pick", "post", "with", "from"].includes(w) && s.includes(w)));
  if (/^undo/.test(low)) return say("Undone.", [{ name: "undo", args: {} }]);
  const days = roster(text, today);
  if (days.length > 1) { const m = missions.find((x) => x.recurrence.type === "roster" && x.title.toLowerCase().split(/\W+/).some((w) => w.length > 3 && low.includes(w))) ?? missions.find((x) => x.recurrence.type === "roster"); const off = days.filter((d) => d.cancelled).length; return say(`${m.title}: ${days.length - off} days set${off ? `, ${off} off` : ""}.`, [{ name: "set_days", args: { mission_id: m.id, days } }]); }
  if (/what now|what next|what should|free|bored|spare/.test(low)) { const pick = missions.filter((m) => m.place && ["available", "overdue", "active"].includes(status[m.id].status) && (m.estimate_minutes ?? 0) <= 60).sort((a, b) => distance(a) - distance(b))[0];
    return pick ? { ...say(`${pick.title}. It's open, and it's the closest thing you can do right now.`), select: pick.id } : say("Nothing is open yet. Enjoy the quiet while it lasts."); }
  if (/\b(done|finished|completed)\b/.test(low) && find(low)) { const m = find(low); return say(`${m.title}, done.`, [{ name: "complete", args: { mission_id: m.id } }]); }
  if (/^skip\b/.test(low) && find(low)) { const m = find(low); return say(`Skipping ${m.title.toLowerCase()}.`, [{ name: "skip", args: { mission_id: m.id } }]); }
  if (/late|move everything/.test(low)) return say("Replanning the whole day comes in Phase 2. For now, tell me one mission and a new time.");
  const commands = []; let lost = null, carryDay = dayOf(text, today);
  for (const raw of text.split(/,\s*(?:and\s+)?(?:then\s+)?|\s+and\s+then\s+|\s+then\s+|;|\.\s+/i).filter((x) => x.trim())) {
    let s = raw; const args = { kind: /\b(see|visit|explore|find|try|coffee|photograph)\b/i.test(raw) ? "exploration" : "chore", starts_on: dayOf(raw, today) ?? carryDay ?? today, window_start: null, window_end: null };
    s = s.replace(new RegExp(`\\b(after|from|at|by|before|until)\\s+(${T}|(?:${W})(?:\\s*(?:am|pm))?)(?=\\W|$)`, "i"), (all, how, t) => { const c = clock(t); if (!c) return all; /by|before|until/i.test(how) ? (args.window_end = c) : (args.window_start = c); return ""; });
    s = s.replace(/\b(on\s+)?(mon|tues?|wed(nes)?|thu(rs)?|fri|sat(ur)?|sun)(day)?\b|\b(today|tomorrow|tonight)\b|നാളെ|ഇന്ന്/gi, "");
    const place = places.find((p) => [p.name, ...p.aliases].some((a) => raw.toLowerCase().includes(a.toLowerCase())));
    const t = title(/[\u0D00-\u0D7F]/.test(s) && /jacket/i.test(s) ? "Pick up the jacket" : s); if (!t) continue;
    if (!place) lost ??= t; commands.push({ name: "create_mission", args: { ...args, title: t, place_id: place?.id ?? null } }); }
  if (!commands.length) return say("Say that another way?");
  if (lost) return say("", commands, `Where is "${lost}"?`, places.filter((p) => !["work", "transport"].includes(p.category)).slice(0, 4).map((p) => ({ label: p.name, id: p.id })));
  return say(commands.length === 1 ? "On the map." : `${commands.length} missions on the map.`, commands);
}
