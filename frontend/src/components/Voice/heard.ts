/** Whether what was heard may be shown. Packet 2D. */

/**
 * True when every letter is a Latin one. Anything else would put a script on the
 * screen that the user speaks but does not read (ADR 0018). Marks and digits of
 * other scripts count too.
 */
export function isLatin(words: string) {
  return /^[\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]*$/u.test(
    words,
  );
}
