/**
 * How many changes wait to be sent. The outbox of `src/commands/` reports it,
 * and the screens read it, as with `connectivity.ts`.
 */
import { atom, useAtomValue } from "jotai";

export const waitingAtom = atom({
  count: 0,
  /** Throws them away. Only for a sign-out, after a yes. */
  discard: () => Promise.resolve(),
});

export function useWaiting() {
  return useAtomValue(waitingAtom);
}
