"""S5. uv run --no-project --with anthropic --with jsonschema python run.py <effort> [--mode format|tool] [--only name] [--repeat n]
Reads ANTHROPIC_API_KEY from the git-ignored .env and never prints it. Stops at a spending cap."""
import argparse, copy, json, re, sys, time, unicodedata
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import anthropic, jsonschema
import cases, world
PROMPTS, MODEL, PRICE, CAP = world.ROOT / "backend/blip/ai/prompts", "claude-haiku-5-5", (0.10, 0.50), 0.40
p = argparse.ArgumentParser(); p.add_argument("effort"); p.add_argument("--mode", default="format"); p.add_argument("--only"); p.add_argument("--repeat", type=int, default=1); p.add_argument("--show", action="store_true"); A = p.parse_args() if __name__ == "__main__" else p.parse_args(["low", "--mode", "tool"])
env = dict(l.split("=", 1) for l in (world.ROOT / ".env").read_text().splitlines() if "=" in l and not l.startswith("#"))
client = anthropic.Anthropic(api_key=env["ANTHROPIC_API_KEY"].strip().strip("'\""), timeout=40, max_retries=1)
CMD = json.loads((world.ROOT / "docs/contracts/commands.schema.json").read_text())
NUL = lambda t: {"anyOf": [t, {"type": "null"}]}
def obj(**props): return {"type": "object", "properties": props, "required": list(props), "additionalProperties": False}
COMMAND = {**obj(commands={"type": "array", "items": {"oneOf": CMD["oneOf"]}}, reply={"type": "string"}, question=NUL({"type": "string"}), options={"type": "array", "items": {"type": "string"}}, mission_id=NUL({"type": "string", "format": "uuid"})), "$defs": CMD["$defs"]}
BRIEF = obj(headline={"type": "string"}, next_mission_id=NUL({"type": "string", "format": "uuid"}), reason={"type": "string"}, order={"type": "array", "items": {"type": "string", "format": "uuid"}})
DROP = {"x-blip", "default", "minLength", "maxLength", "minimum", "maximum", "minItems", "maxItems", "pattern"}
def plain(s, inside=False):
    """Our schema in the subset the vendor accepts. What is dropped here is still checked by us afterwards."""
    if isinstance(s, list): return [plain(x) for x in s]
    if not isinstance(s, dict): return s
    if inside: return {k: plain(v) for k, v in s.items()}
    return {("anyOf" if k == "oneOf" else k): plain(v, k in ("properties", "$defs")) for k, v in s.items() if k not in DROP}
spent = [0.0]
def ask(system, content, schema):
    if spent[0] > CAP: raise RuntimeError("spending cap reached")
    kw = {"output_config": {"effort": A.effort}}
    if A.mode == "format": kw["output_config"]["format"] = {"type": "json_schema", "schema": plain(schema)}
    else: kw |= {"tools": [{"name": "answer", "description": "Your whole answer.", "input_schema": schema}], "tool_choice": {"type": "tool", "name": "answer"} if A.mode == "forced" else {"type": "auto"}}; system += "\n\nAnswer only by calling the `answer` tool, once."
    t = time.perf_counter()
    r = client.messages.create(model=MODEL, max_tokens=6000, system=[{"type": "text", "text": system, "cache_control": {"type": "ephemeral"}}], messages=[{"role": "user", "content": content}], **kw)
    s, u = time.perf_counter() - t, r.usage
    inp = u.input_tokens + 1.25 * (u.cache_creation_input_tokens or 0) + 0.1 * (u.cache_read_input_tokens or 0)
    cost = (inp * PRICE[0] + u.output_tokens * PRICE[1]) / 1e6; spent[0] += cost
    if r.stop_reason not in ("end_turn", "tool_use"): raise AssertionError(f"stopped: {r.stop_reason}")
    data = next((b.input for b in r.content if b.type == "tool_use"), None) if A.mode != "format" else json.loads(next(b.text for b in reversed(r.content) if b.type == "text"))
    assert data is not None, "no answer"
    return data, {"s": s, "cost": cost, "in": u.input_tokens + (u.cache_creation_input_tokens or 0) + (u.cache_read_input_tokens or 0), "cached": u.cache_read_input_tokens or 0, "out": u.output_tokens}
def latin(text): return all(not c.isalpha() or "LATIN" in unicodedata.name(c, "") for c in text)
def strings(x): return [x] if isinstance(x, str) else [t for v in (x.values() if isinstance(x, dict) else x if isinstance(x, list) else []) for t in strings(v)]
def clock_ok(text, snap, extra=""):
    known = {f"{int(h)}:{m}" for h, m in re.findall(r"(\d{2}):(\d{2})", json.dumps(snap) + extra)}; known |= {f"{(int(k.split(':')[0]) - 1) % 12 + 1}:{k.split(':')[1]}" for k in known}
    bad = [t for t in re.findall(r"\b(\d{1,2}:\d{2})\b", text) if f"{int(t.split(':')[0])}:{t.split(':')[1]}" not in known]; assert not bad, f"times not in the data: {bad}"
def words_ok(text):
    bad = re.findall(r"(?i)\b(tasks?|to-?dos?|items?|dormant|available|upcoming|overdue mission|the only|closest|nearest|most urgent)\b", text) + re.findall(r"\b(?:1[3-9]|2[0-3]|0\d):\d{2}\b", text); assert not bad, f"wording {bad}: {text}"
def days_ok(text, m, now):
    from datetime import date
    today = date.fromisoformat(now[:10]); near = [date.fromisoformat(m[k][:10]) for k in ("starts_at", "ends_at") if m[k]]
    known = {f"{d:%A}".lower() for d in near} | ({"tomorrow"} if any((d - today).days == 1 for d in near) else set())
    bad = {w.lower() for w in re.findall(r"(?i)\b(tomorrow|mon|tues|wednes|thurs|fri|satur|sun)(?:day)?\b", text)}; bad = {w if w == "tomorrow" else w + "day" for w in bad} - known; assert not bad, f"day {bad}: {text}"
    assert not re.search(r"(?i)\bdays?\b (?:to go|left)", text), text
def body(snap, **more): return "\n\n".join([f"<snapshot>\n{json.dumps(snap, ensure_ascii=False, separators=(',', ':'))}\n</snapshot>", f"<calendar>\n{world.calendar(snap['now'])}\n</calendar>"] + [f"<{k}>\n{v}\n</{k}>" for k, v in more.items() if v])
def request(c):
    name, text, now, opt, check = c; snap = world.snapshot(now, extra=opt.get("extra", ())); a = m = None
    try:
        a, m = ask((PROMPTS / "command.md").read_text(), body(snap, earlier=json.dumps(opt["earlier"], ensure_ascii=False) if "earlier" in opt else "", request=text), COMMAND)
        jsonschema.validate(a, COMMAND); assert latin(" ".join(strings(a))), "not in Latin letters"; assert len(a["reply"]) <= 160 and "!" not in a["reply"], f"reply style: {a['reply']}"
        ids = {x["id"] for x in snap["missions"] + snap["places"]} | {c["args"].get("ref") for c in a["commands"]} - {None}
        used = [v for c in a["commands"] for k in ("mission_id", "place_id") if (v := c["args"].get(k))] + [v for c in a["commands"] for v in c["args"].get("after", [])] + ([a["mission_id"]] if a["mission_id"] else [])
        assert set(used) <= ids, f"unknown ids {set(used) - ids}"; clock_ok(a["reply"], snap, text + json.dumps(a["commands"])); words_ok(a["reply"] + " " + (a["question"] or "")); check(a); return name, None, a, m
    except (AssertionError, KeyError, jsonschema.ValidationError, json.JSONDecodeError) as e: return name, f"{type(e).__name__}: {str(e).splitlines()[0]}", a, m
    except anthropic.APIError as e: return name, f"API {getattr(e, 'status_code', '')} {str(e)[:300]}", a, m
def brief(c):
    name, now, opt, want = c; snap = world.snapshot(now, opt.get("events", ()), opt.get("extra", ())); a = m = None
    try:
        a, m = ask((PROMPTS / "brief.md").read_text(), body(snap), BRIEF); jsonschema.validate(a, BRIEF); st = {x["id"]: x["status"] for x in snap["missions"]}; nid = a["next_mission_id"]
        assert nid in [k and world.MID[k] for k in want], f"next is {world.KEY.get(nid, nid)}"; assert nid is None or st[nid] in ("active", "overdue", "available", "upcoming")
        assert len(set(a["order"])) == len(a["order"]) and all(st.get(i) in ("active", "overdue", "available", "upcoming", "locked") for i in a["order"]), "order"; assert (a["order"][:1] or [None])[0] == nid, "order does not start with next"
        t = a["headline"] + " " + a["reason"]; assert latin(t) and "!" not in t and len(a["headline"]) <= 90 and len(a["reason"]) <= 140, f"style: {len(a['headline'])}/{len(a['reason'])}"; clock_ok(t, snap); words_ok(t); days_ok(t, next(x for x in snap["missions"] if x["id"] == nid), snap["now"]); return name, None, a, m
    except (AssertionError, KeyError, jsonschema.ValidationError, json.JSONDecodeError) as e: return name, f"{type(e).__name__}: {str(e).splitlines()[0]}", a, m
    except anthropic.APIError as e: return name, f"API {getattr(e, 'status_code', '')} {str(e)[:300]}", a, m
def short(a):
    if a is None: return ""
    t = json.dumps(a, ensure_ascii=False)
    for i, k in world.KEY.items(): t = t.replace(i, k)
    return t
def main():
    for kind, fn, items in (("command", request, cases.REQUESTS), ("brief", brief, cases.BRIEFS)):
        todo = [c for c in items if not A.only or c[0] in A.only.split(",")] * A.repeat
        if not todo: continue
        first = [fn(todo[0])]  # alone, so that the rest can read the cached prompt
        with ThreadPoolExecutor(6) as ex: res = first + list(ex.map(fn, todo[1:]))
        ms = [m for *_, m in res if m]
        for n, bad, a, m in res: print(("FAIL " if bad else "ok   ") + f"{kind}/{n:16}", f"{m['s']:.1f}s" if m else "", bad or "", short(a) if bad or A.show else "")
        if ms:
            ss = sorted(m["s"] for m in ms); print(f"== {MODEL} {A.effort} {A.mode} {kind}: {sum(not r[1] for r in res)} of {len(res)} right; median {ss[len(ss)//2]:.1f} s, slowest {ss[-1]:.1f} s; tokens in {sum(m['in'] for m in ms)//len(ms)} (cached {sum(m['cached'] for m in ms)//len(ms)}), out {sum(m['out'] for m in ms)//len(ms)}; ${sum(m['cost'] for m in ms)/len(ms):.5f} each\n")
    print(f"spent ${spent[0]:.4f}")
if __name__ == "__main__": main()
