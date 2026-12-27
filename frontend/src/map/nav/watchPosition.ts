/**
 * Keeps `positionAtom` up to date while the user wants it. Only a tap asks
 * for permission. Watching starts on its own only when it was granted before.
 */
import { positionAtom, positionStateAtom } from "@/atoms/position";
import {
  noteWatched,
  roundCoordinates,
  type DevicePosition,
} from "@/lib/geolocation";
import { getDefaultStore } from "jotai";

const store = getDefaultStore();
/** The browser's watch, or null while none runs. */
let watchId: number | null = null;
/** Someone asked to watch and has not stopped. Pausing keeps this on. */
let wanted = false;

function begin() {
  if (watchId !== null) return;
  if (!("geolocation" in navigator)) {
    store.set(positionStateAtom, "unavailable");
    return;
  }
  if (store.get(positionStateAtom) !== "found")
    store.set(positionStateAtom, "waiting");

  watchId = navigator.geolocation.watchPosition(
    ({ coords }) => {
      const position: DevicePosition = {
        ...roundCoordinates(coords),
        accuracy: coords.accuracy,
      };
      noteWatched(position);
      store.set(positionAtom, position);
      store.set(positionStateAtom, "found");
    },
    (error) => {
      // A refusal ends the watch. Any other failure keeps the last position.
      noteWatched(null);
      if (error.code === error.PERMISSION_DENIED) {
        watchId = null;
        wanted = false;
        store.set(positionStateAtom, "denied");
        return;
      }
      store.set(positionStateAtom, "unavailable");
    },
    { enableHighAccuracy: true, maximumAge: 5000 },
  );
}

/** Starts watching. Does nothing while a watch runs. */
export function startWatching() {
  wanted = true;
  begin();
}

/** Remembers that the watch is wanted, without starting it yet. */
export function markWanted() {
  wanted = true;
}

/** Stops the browser's watch but remembers that it was wanted. */
export function pauseWatching() {
  if (watchId === null) return;
  navigator.geolocation.clearWatch(watchId);
  watchId = null;
  noteWatched(null);
}

/** Starts again after a pause, and only if somebody asked to watch. */
export function resumeWatching() {
  if (wanted) begin();
}

/** Stops for good. The next `startWatching` begins again. */
export function stopWatching() {
  wanted = false;
  pauseWatching();
}
