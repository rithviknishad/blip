import { useEffect } from "react";

/**
 * Keeps `--keyboard` at the height that the on-screen keyboard covers. iOS lays
 * the keyboard over the page instead of making the page smaller, so anything
 * fixed to the bottom has to move up by itself.
 */
export function useKeyboardInset() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      // Small differences are the browser's own bars, not a keyboard.
      const inset = viewport.scale === 1 && covered > 80 ? covered : 0;
      document.documentElement.style.setProperty("--keyboard", `${inset}px`);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);
}
