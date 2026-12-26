/**
 * What counts as yes and as no, in English and in Malayalam. The speech service
 * writes Malayalam, and English words in it, in Malayalam script. These lists are
 * compared and never shown.
 *
 * Only a whole sentence counts, so "yes, but the other one" is not a yes. A word
 * that can also mean something else is left out: a wrong yes deletes something,
 * and a missing one only means saying it again.
 */
const YES = [
  "yes",
  "yes please",
  "yes yes",
  "yes do it",
  "yes go ahead",
  "yes delete",
  "yes delete it",
  "yes change them",
  "yeah",
  "yep",
  "yup",
  "sure",
  "ok",
  "okay",
  "do it",
  "go ahead",
  "delete it",
  "change them",
  "athe",
  "sheri",
  "അതെ",
  "അതേ",
  "ഉവ്വ്",
  "ശരി",
  "യെസ്",
  "ഓക്കെ",
  "ഓക്കേ",
  "ചെയ്തോളൂ",
];

const NO = [
  "no",
  "no no",
  "no thanks",
  "no thank you",
  "no don't",
  "nope",
  "nah",
  "don't",
  "don't do it",
  "don't delete it",
  "stop",
  "cancel",
  "keep it",
  "leave it",
  "never mind",
  "venda",
  "alla",
  "വേണ്ട",
  "വേണ്ടാ",
  "അല്ല",
  "ഇല്ല",
  "നോ",
  "ക്യാൻസൽ",
];

/** Words without capitals and signs, to compare what was heard. */
export function plain(words: string) {
  return words
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/’/g, "'")
    .replace(/[^\p{L}\p{M}\p{N}']+/gu, " ")
    .trim();
}

const YES_WORDS = new Set(YES.map(plain));
const NO_WORDS = new Set(NO.map(plain));

/** Null for any other words. */
export function yesOrNo(words: string): boolean | null {
  const said = plain(words);
  if (YES_WORDS.has(said)) return true;
  return NO_WORDS.has(said) ? false : null;
}
