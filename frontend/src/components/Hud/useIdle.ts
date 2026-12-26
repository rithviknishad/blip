import { mapAtom } from "@/map/mapAtom";
import { useWorld } from "@/world/useWorld";
import { useRouterState } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useEffect, useRef } from "react";

/** How long nothing happens before the controls fade. */
export const IDLE_AFTER_MS = 6000;
const IDLE_CLASS = "idle";
const WAKE_EVENTS = ["pointerdown", "keydown", "wheel"] as const;

/**
 * Adds the class `idle` to the body after IDLE_AFTER_MS without a touch, a key,
 * a wheel or a move of the map by the user. Any of those, a new notice, another
 * screen, a mission that becomes overdue, or a page that becomes visible, wakes
 * it at once.
 */
export function useIdle() {
  const map = useAtomValue(mapAtom);
  const world = useWorld();
  const overdue = world.missions
    .filter((mission) => mission.derived.status === "overdue")
    .map((mission) => mission.id)
    .join(",");
  const wakeRef = useRef<(() => void) | null>(null);

  // A mission that is overdue now but was not before wakes the controls.
  const seen = useRef("");
  useEffect(() => {
    const before = new Set(seen.current.split(",").filter(Boolean));
    const fresh = overdue.split(",").some((id) => id && !before.has(id));
    seen.current = overdue;
    if (fresh) wakeRef.current?.();
  }, [overdue]);

  // A card can open by itself, as on arrival.
  const path = useRouterState({ select: (state) => state.location.pathname });
  useEffect(() => wakeRef.current?.(), [path]);

  useEffect(() => {
    const body = document.body;
    let timer: number | undefined;
    const wake = () => {
      body.classList.remove(IDLE_CLASS);
      window.clearTimeout(timer);
      timer = window.setTimeout(
        () => body.classList.add(IDLE_CLASS),
        IDLE_AFTER_MS,
      );
    };
    wakeRef.current = wake;
    wake();

    const onVisible = () => {
      if (document.visibilityState === "visible") wake();
    };
    WAKE_EVENTS.forEach((name) => window.addEventListener(name, wake));
    document.addEventListener("visibilitychange", onVisible);

    // A new notice is a toast of the sonner library, added to the page.
    const notices = new MutationObserver((records) => {
      const added = records.some((record) =>
        [...record.addedNodes].some(
          (node) =>
            node instanceof Element &&
            (node.matches("[data-sonner-toast]") ||
              node.querySelector("[data-sonner-toast]") !== null),
        ),
      );
      if (added) wake();
    });
    notices.observe(body, { childList: true, subtree: true });

    // Movement by the user has an original event; the app's own flights do not.
    const onMove = (event: { originalEvent?: Event }) => {
      if (event.originalEvent) wake();
    };
    map?.on("movestart", onMove);

    return () => {
      window.clearTimeout(timer);
      body.classList.remove(IDLE_CLASS);
      WAKE_EVENTS.forEach((name) => window.removeEventListener(name, wake));
      document.removeEventListener("visibilitychange", onVisible);
      notices.disconnect();
      map?.off("movestart", onMove);
      wakeRef.current = null;
    };
  }, [map]);
}
