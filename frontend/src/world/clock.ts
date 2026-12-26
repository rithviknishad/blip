/**
 * One clock for the whole app. Every caller of `useWorld` reads the same
 * instant, so two parts of a screen never disagree. The timer runs only while
 * something reads it.
 */
import { queryClient } from "@/Utils/request/queryClient";
import { atom } from "jotai";

export const CLOCK_TICK_MS = 30_000;

/** Counts the reasons to read the clock again. */
const reasonsAtom = atom(0);

reasonsAtom.onMount = (bump) => {
  const timer = setInterval(() => bump((n) => n + 1), CLOCK_TICK_MS);
  // Timers sleep while the phone is locked.
  const onVisibility = () => bump((n) => n + 1);
  document.addEventListener("visibilitychange", onVisibility);
  // New missions or events may change the day, so read the clock again.
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    const key = event.query.queryKey[0];
    if (key === "missions" || key === "events") bump((n) => n + 1);
  });
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
    unsubscribe();
  };
};

/** The instant now. The same object for everyone who reads it between reasons. */
export const nowAtom = atom((get) => {
  get(reasonsAtom);
  return new Date();
});
