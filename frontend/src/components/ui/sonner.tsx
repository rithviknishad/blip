import { GAP, reachAtom } from "@/atoms/hud";
import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { useAtomValue, useSetAtom } from "jotai";
import { useCallback } from "react";
import { Toaster as Sonner } from "sonner";

/** Picking a spot has its own buttons at the top and at the bottom. Pixels. */
const PICKING = 92;
/** A panel higher than this part of the screen leaves no room above it. */
const HIGH = 0.6;

/** Where a notice stands clear of everything that can be tapped. */
function usePlace(): { top?: string; bottom?: string } {
  const docked = useIsDocked();
  const picking = useAtomValue(pickingAtom);
  const { bottom: panel } = useAtomValue(mapInsetsAtom);
  const { bottom } = useAtomValue(reachAtom);
  if (picking)
    return docked
      ? { bottom: `${PICKING}px` }
      : { top: `calc(var(--safe-t) + ${PICKING}px)` };
  if (!docked && panel > window.innerHeight * HIGH)
    return { top: `calc(var(--safe-t) + ${GAP}px)` };
  // On the bar with all that stands on it now, or on a low sheet.
  const under = Math.max(bottom, panel);
  return { bottom: `calc(max(var(--safe-b), ${under}px) + ${GAP}px)` };
}

/** Tells the parts of the HUD how high the notice at the bottom is. */
function useNoticeHeight() {
  const setReach = useSetAtom(reachAtom);
  return useCallback(
    (list: HTMLElement | null) => {
      if (!list) return;
      const measure = () => {
        const front = list.querySelector<HTMLElement>(
          "[data-front=true][data-y-position=bottom]:not([data-removed=true])",
        );
        const notice = front?.offsetHeight ?? 0;
        setReach((all) => (all.notice === notice ? all : { ...all, notice }));
      };
      const observer = new MutationObserver(measure);
      const attributeFilter = ["data-front", "data-removed", "style"];
      observer.observe(list, {
        childList: true,
        subtree: true,
        attributeFilter,
      });
      return () => observer.disconnect();
    },
    [setReach],
  );
}

/**
 * Notices, one at a time, above whatever is at the bottom of the screen. Mounted
 * once, in App. Show one with `toast(t("..."))`.
 */
export function Toaster() {
  const place = usePlace();
  const docked = useIsDocked();
  const list = useNoticeHeight();
  return (
    <Sonner
      ref={list}
      theme="dark"
      position={place.top ? "top-center" : "bottom-center"}
      visibleToasts={1}
      // In the middle of the bar, which has the board to its left.
      style={docked ? { left: "calc(50% + 166px)" } : undefined}
      offset={place}
      mobileOffset={{ ...place, left: 12, right: 12 }}
      icons={{ success: null, info: null, warning: null, error: null }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: "toast glass bg-hud w-full animate-none wrap-anywhere",
          content: "flex-1",
          error: "text-warn",
          actionButton: "focus-ring text-ink",
        },
      }}
    />
  );
}
