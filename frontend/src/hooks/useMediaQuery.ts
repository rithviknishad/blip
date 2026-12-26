import { useSyncExternalStore } from "react";

export function useMediaQuery(media: string) {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(media);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(media).matches,
    () => false,
  );
}

/** Wide enough to dock panels beside the map. The same width as `lg:`. */
export function useIsDocked() {
  return useMediaQuery("(min-width: 64rem)");
}
