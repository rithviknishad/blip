import type { Fix } from "@/location/arrival";

/**
 * Hands on every position of the device while the page is visible, with the time
 * at which it was taken. `positionAtom` has no time, and a phone that wakes up
 * can first give a position from long ago. Returns a function that stops it.
 *
 * The browser asks for permission if nobody has yet, so wait for a tap or for
 * the first position. What goes wrong is said by the watch of the map.
 */
export function watchFixes(onFix: (fix: Fix) => void): () => void {
  if (!("geolocation" in navigator)) return () => {};
  const { geolocation } = navigator;
  let watch: number | null = null;
  const stop = () => {
    if (watch !== null) geolocation.clearWatch(watch);
    watch = null;
  };
  const start = () => {
    watch ??= geolocation.watchPosition(
      ({ coords: { latitude, longitude, accuracy }, timestamp }) =>
        onFix({ latitude, longitude, accuracy, at: timestamp }),
      () => {},
      { enableHighAccuracy: true, maximumAge: 0 },
    );
  };
  const onVisibility = () => (document.hidden ? stop() : start());
  onVisibility();
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    document.removeEventListener("visibilitychange", onVisibility);
    stop();
  };
}
