import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { useAtomValue } from "jotai";
import { Toaster as Sonner } from "sonner";

/** The command bar with its space below. On a phone the legend is above it. */
const BAR = 98;
const LEGEND = 54;
/** A panel higher than this part of the screen leaves no room above it. */
const HIGH = 0.6;

/** Where a notice stands clear of everything that can be tapped. */
function usePlace(): { top?: string; bottom?: string } {
  const docked = useIsDocked();
  // Picking a spot has its own buttons at the top and at the bottom.
  const picking = useAtomValue(pickingAtom);
  const { bottom: panel } = useAtomValue(mapInsetsAtom);
  if (docked) return { bottom: `${picking ? 104 : BAR}px` };
  if (picking) return { top: "calc(var(--safe-t) + 92px)" };
  if (panel > window.innerHeight * HIGH)
    return { top: "calc(var(--safe-t) + 12px)" };
  // A card or a low sheet takes the place of the bar and the legend.
  if (panel > 0) return { bottom: `${panel + 12}px` };
  return { bottom: `calc(var(--safe-b) + ${BAR + LEGEND}px)` };
}

/**
 * Notices, one at a time, above whatever is at the bottom of the screen. Mounted
 * once, in App. Show one with `toast(t("..."))`.
 */
export function Toaster() {
  const place = usePlace();
  const docked = useIsDocked();
  return (
    <Sonner
      theme="dark"
      position={place.top ? "top-center" : "bottom-center"}
      visibleToasts={1}
      // In the middle of the bar, which has the board to its left.
      style={docked ? { left: "calc(50% + 186px)" } : undefined}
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
