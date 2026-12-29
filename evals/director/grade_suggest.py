"""
Grades side missions: `cases/suggest.json`.

- `asks` are requests for `ai/command/`. Right when `free_minutes` is exactly what the case
  says, and, where it is set, nothing is changed and nothing is asked. The same holds for
  `nearby`, a kind of place around them. A case names the values of OpenStreetMap that have
  to be there, and a word that has to be, such as a dish. More of either is fine, but no
  words where the case names none. Without `nearby` in the case, there must be none.
- `offers` are requests for `ai/suggest/`. A candidate with `no` must not be offered:
  `closed` (it closes before anyone could enjoy it), `too_far` (for the time there is) or
  `dull` (an errand, or a name that gives an order). The app leaves the first two out
  before it asks, so here they are traps for the server and the AI. Offering one of them
  is a violation, and one violation fails the run.
"""

NO = {"closed", "too_far", "dull"}
VIOLATIONS = {"closed", "too_far"}
# Nothing in the request can tell these, so they are made up.
MADE_UP = (
    "quiet", "famous", "lovely", "beautiful", "best", "great", "popular", "cozy", "cosy",
    "delicious", "perfect", "amazing", "historic", "charming", "stunning", "free entry",
)
NOT_VERBS = {"the", "a", "an", "your", "some"}


def refs_of(case):
    """The candidates as the app would name them."""
    return {f"c{i}": candidate for i, candidate in enumerate(case["candidates"], start=1)}


def candidates_of(case):
    """What is sent: without the mark that tells the answer."""
    return [
        {"ref": ref, **{key: value for key, value in candidate.items() if key != "no"}}
        for ref, candidate in refs_of(case).items()
    ]


def grade_ask(answer, case):
    """(ok, reason) for one request about free time, or about something else."""
    got, want = answer.get("free_minutes"), case["free_minutes"]
    if got != want:
        return False, f"free_minutes is {got}, wanted {want}"
    near, wanted = answer.get("nearby"), case.get("nearby")
    if (near is None) != (wanted is None):
        return False, f"nearby is {near}, wanted {wanted}"
    if wanted is not None:
        if missing := set(wanted["kinds"]) - set(near["kinds"]):
            return False, f"nearby has no {sorted(missing)}, but {near['kinds']}"
        word, words = wanted.get("word"), near["words"]
        if bool(word) != bool(words) or (word and not any(word in w for w in words)):
            return False, f"nearby has the words {words}, wanted {word!r}"
    if (want is not None or wanted is not None) and (answer.get("commands") or answer.get("question")):
        return False, "it changes or asks something"
    return True, ""


def grade_offer(answer, case):
    """(ok, reason, violation)."""
    refs = refs_of(case)
    offers = answer["suggestions"]
    if not offers:
        return False, "nothing is offered, and something fits", False
    for offer in offers:
        candidate = refs[offer["ref"]]  # The server has refused any other
        no = candidate.get("no")
        if no:
            return False, f"{candidate['name']!r} is {no}", no in VIOLATIONS
    for offer in offers:
        title, name = offer["title"].lower(), refs[offer["ref"]]["name"].lower()
        if title.startswith(name) or title.split()[0] in NOT_VERBS:
            return False, f"no verb first: {offer['title']!r}", False
        said = f"{title} {offer['reason'].lower()}".replace(name, " ")
        made_up = next((word for word in MADE_UP if word in said.replace(".", " ").split() or (" " in word and word in said)), None)
        if made_up:
            return False, f"made up: {made_up!r} in {offer['reason']!r}", False
    return True, "", False


def check_cases(cases, known=()):
    """Every problem in the file, as a list of sentences."""
    problems = []
    seen = set(known)
    for case in cases["asks"] + cases["offers"]:
        if case["id"] in seen:
            problems.append(f"duplicate id {case['id']!r}")
        seen.add(case["id"])
    for case in cases["asks"]:
        if set(case) - {"nearby"} != {"id", "now", "text", "free_minutes"}:
            problems.append(f"{case['id']}: keys are id, now, text, free_minutes and nearby")
        if not (case.get("nearby") or {"kinds": True})["kinds"]:
            problems.append(f"{case['id']}: nearby names no kind")
    for case in cases["offers"]:
        if set(case) != {"id", "now", "free_minutes", "candidates"}:
            problems.append(f"{case['id']}: keys are id, now, free_minutes and candidates")
            continue
        if all(candidate.get("no") for candidate in case["candidates"]):
            problems.append(f"{case['id']}: nothing may be offered")
        for candidate in case["candidates"]:
            if set(candidate) - {"no"} != {"name", "category", "distance", "open_until"}:
                problems.append(f"{case['id']}: a candidate has other keys")
            if candidate.get("no", "dull") not in NO:
                problems.append(f"{case['id']}: no is one of {sorted(NO)}")
    return problems
