"""
How many words were heard wrong. Standard library only.

It is the usual count: words changed, left out or added, for each word that was said. The
service writes some words in another way than phrases.json does, and that is not a mistake:
- numbers and times: "two p.m." and "2:00 PM"; "പത്തു മണിക്ക്" and "10:00 മണിക്ക്"
- English words inside Malayalam, in Malayalam letters: "ferry" and "ഫെറി". Two words in
  different letters are the same when their consonants sound the same
- two words written as one: "ആറു മണിക്ക്" and "ആറുമണിക്ക്"
Another spelling of a Malayalam word still counts as wrong, so the real share is lower.
"""

import re
import unicodedata

NUMBERS = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15, "thirty": 30,
    "രണ്ടു": 2, "രണ്ട്": 2, "മൂന്നു": 3, "മൂന്ന്": 3, "നാലു": 4, "നാല്": 4, "അഞ്ചു": 5, "അഞ്ച്": 5,
    "ആറു": 6, "ആറ്": 6, "ഏഴു": 7, "ഏഴ്": 7, "എട്ടു": 8, "എട്ട്": 8, "ഒൻപതു": 9, "ഒൻപത്": 9,
    "ഒമ്പതു": 9, "ഒമ്പത്": 9, "പത്തു": 10, "പത്ത്": 10,
}  # fmt: skip
HOUR = re.compile(rf"\b({'|'.join(NUMBERS)})(?=മണി)")
# A consonant and the sign that joins it to the next one, as older text writes n, r and l.
CHILLU = {"ന്\u200d": "ൻ", "ണ്\u200d": "ൺ", "ര്\u200d": "ർ", "ല്\u200d": "ൽ", "ള്\u200d": "ൾ"}
SOUNDS_ML = {
    **dict.fromkeys("കഖ", "k"), **dict.fromkeys("ഗഘ", "g"), **dict.fromkeys("ചഛ", "c"),
    **dict.fromkeys("ജഝ", "j"), **dict.fromkeys("ടഠതഥ", "t"), **dict.fromkeys("ഡഢദധ", "d"),
    **dict.fromkeys("ങഞണനൺൻ", "n"), **dict.fromkeys("ബഭ", "b"), **dict.fromkeys("മം", "m"),
    **dict.fromkeys("രറർഴ", "r"), **dict.fromkeys("ലളൽൾ", "l"), **dict.fromkeys("ശഷസ", "s"),
    "പ": "p", "ഫ": "f", "വ": "v", "ക്ഷ": "ks",
}  # fmt: skip
ENGLISH_SPELLING = (
    ("tion", "sn"), ("gh", ""), ("ph", "f"), ("sh", "s"), ("ch", "C"), ("th", "t"), ("ck", "k"),
    ("x", "ks"), ("w$", ""), (r"c(?=[eiy])", "s"), ("c", "k"), ("C", "c"), (r"g(?=[eiy])", "j"),
    ("w", "v"), ("z", "s"), ("q", "k"), ("[aeiouyh]", ""),
)  # fmt: skip


def sound(word):
    """The consonants of a word, one letter for each sound: "market" and "മാർക്കറ്റ്" are "mrkt"."""
    for spelling, letters in ENGLISH_SPELLING:
        word = re.sub(spelling, letters, word)
    word = word.replace("റ്റ", "ട")
    word = re.sub("ം(?=[കഗ])", "ൻ", word)
    letters = "".join(SOUNDS_ML.get(c, c if c.isascii() else "") for c in word)
    return re.sub(r"(.)\1+", r"\1", letters)


def words_of(text):
    text = unicodedata.normalize("NFC", text)
    for old, new in CHILLU.items():
        text = text.replace(old, new)
    text = re.sub("[\u200b-\u200d]", "", text).casefold()
    text = re.sub(r"\b([ap])\.m\b\.?", r"\1m", text)
    text = re.sub(r"(\d+):(\d\d)", lambda m: m[1] if m[2] == "00" else f"{m[1]} {m[2]}", text)
    text = HOUR.sub(lambda m: f"{NUMBERS[m[1]]} ", text)
    text = re.sub(r"(\d)(?=[^\W\d])", r"\1 ", text)
    # A dash joins an English word to its Malayalam ending: "market-ൽ".
    text = re.sub(r"['’‑-]", "", text)
    words = "".join(c if c.isalnum() or unicodedata.category(c).startswith("M") else " " for c in text).split()
    return [str(NUMBERS.get(word, word)) for word in words]


def same(a, b):
    if a == b:
        return True
    in_latin = [bool(re.search("[a-z]", word)) for word in (a, b)]
    return in_latin[0] != in_latin[1] and sound(a) == sound(b) != ""


def wrong_words(said, heard):
    """(how many words are wrong, how many were said)"""
    said, heard = words_of(said), words_of(heard)
    # best[j]: the fewest mistakes between the first i words said and the first j heard.
    rows = [list(range(len(heard) + 1))]
    for i, word in enumerate(said, 1):
        row = [i]
        for j, other in enumerate(heard, 1):
            costs = [rows[-1][j] + 1, row[-1] + 1, rows[-1][j - 1] + (not same(word, other))]
            if i > 1 and same(said[i - 2] + word, other):
                costs.append(rows[-2][j - 1])
            if j > 1 and same(word, heard[j - 2] + other):
                costs.append(rows[-1][j - 2])
            row.append(min(costs))
        rows.append(row)
    return rows[-1][-1], len(said)
