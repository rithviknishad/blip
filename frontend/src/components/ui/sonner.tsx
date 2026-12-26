import { pickingAtom } from "@/atoms/map";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { useAtomValue } from "jotai";
import { Toaster as Sonner } from "sonner";

/**
 * Notices, one at a time. Mounted once, in App. Show one with
 * `toast(t("..."))`. On a phone they come in at the top, because sheets and
 * their buttons are at the bottom.
 */
export function Toaster() {
  const docked = useIsDocked();
  // Picking a spot has its own buttons at the top and at the bottom.
  const picking = useAtomValue(pickingAtom);
  return (
    <Sonner
      theme="dark"
      position={docked ? "bottom-center" : "top-center"}
      visibleToasts={1}
      offset={{ bottom: picking ? 104 : 24 }}
      mobileOffset={{
        top: `calc(var(--safe-t) + ${picking ? 92 : 12}px)`,
        left: 12,
        right: 12,
      }}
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
