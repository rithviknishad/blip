import { useEffect, useRef } from "react";

/** Taps that come this soon after a status change are ignored. Milliseconds. */
export const SETTLE_MS = 600;

/**
 * A second quick tap on Start lands on Done, which takes the same place once the
 * status changes. So the main buttons ignore taps for a moment after a change.
 * Returns a function that says whether a tap counts now. The first status, when
 * the card opens, does not count as a change.
 */
export function useTapGuard(
  status: string,
  settleMs = SETTLE_MS,
): () => boolean {
  const changedAt = useRef<number | null>(null);
  const last = useRef(status);
  useEffect(() => {
    if (last.current === status) return;
    last.current = status;
    changedAt.current = Date.now();
  }, [status]);
  return () =>
    changedAt.current === null || Date.now() - changedAt.current >= settleMs;
}
