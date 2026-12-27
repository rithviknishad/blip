import { reachAtom } from "@/atoms/hud";
import { useSetAtom } from "jotai";
import { useCallback } from "react";

/** How far something that stands at the bottom comes up. Pixels. */
export const heightOf = (strip: HTMLElement) =>
  Math.ceil(window.innerHeight - strip.getBoundingClientRect().top);

/**
 * For the `ref` of a strip of the HUD: tells the other parts how far it comes into
 * the screen, with the notch, the keyboard and everything that stands on it.
 */
export function useReach(edge: "top" | "bottom") {
  const setReach = useSetAtom(reachAtom);
  return useCallback(
    (strip: HTMLElement | null) => {
      if (!strip) return;
      const measure = () => {
        const { bottom, height } = strip.getBoundingClientRect();
        const reach = edge === "top" ? bottom : heightOf(strip);
        setReach((all) => ({ ...all, [edge]: height ? reach : 0 }));
      };
      const observer = new ResizeObserver(measure);
      observer.observe(strip);
      // The keyboard moves the strip without changing its size.
      const onKeyboard = () => requestAnimationFrame(measure);
      window.visualViewport?.addEventListener("resize", onKeyboard);
      return () => {
        observer.disconnect();
        window.visualViewport?.removeEventListener("resize", onKeyboard);
        setReach((all) => ({ ...all, [edge]: 0 }));
      };
    },
    [edge, setReach],
  );
}
