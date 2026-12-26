import {
  markWanted,
  pauseWatching,
  resumeWatching,
  startWatching,
  stopWatching,
} from "@/map/nav/watchPosition";
import { useEffect } from "react";

/**
 * Watches the position when permission was already granted. Never asks.
 * Stops while the page is hidden.
 */
export function useWatchPosition() {
  useEffect(() => {
    let cancelled = false;
    const checkGranted = async () => {
      try {
        const status = await navigator.permissions?.query({
          name: "geolocation",
        });
        if (status?.state !== "granted" || cancelled) return;
        // Hidden, the watch is only wanted: it starts when the page is shown.
        if (document.hidden) markWanted();
        else startWatching();
      } catch {
        // Some browsers do not know this permission. Then nothing starts.
      }
    };
    void checkGranted();

    const onVisibility = () => {
      if (document.hidden) pauseWatching();
      else resumeWatching();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibility);
      stopWatching();
    };
  }, []);
}
