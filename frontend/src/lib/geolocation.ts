import type { Coordinates } from "@/types/place/place";

export type LocationErrorCode = "denied" | "unavailable";

export class LocationError extends Error {
  readonly code: LocationErrorCode;

  constructor(code: LocationErrorCode) {
    super(code);
    this.name = "LocationError";
    this.code = code;
  }
}

export interface DevicePosition extends Coordinates {
  /** Radius in metres that the position is probably within. */
  accuracy: number;
}

/** Six decimals are about 10 cm, and the most the API accepts. */
export function roundCoordinates({ latitude, longitude }: Coordinates) {
  return {
    latitude: Number(latitude.toFixed(6)),
    longitude: Number(longitude.toFixed(6)),
  };
}

/** What the map's own watch heard last. Null while it does not run. */
let watched: DevicePosition | null = null;

/** For the watch of the map: each position it hears, and null when it stops. */
export function noteWatched(position: DevicePosition | null) {
  watched = position;
}

const PATIENCE_MS = 15_000;
/** With a position of the watch there is an answer already, so ask only shortly. */
const PATIENCE_WHEN_WATCHED_MS = 1_000;

/**
 * Asks the device once where it is. Call it only from a tap: the first call
 * makes the browser ask for permission.
 *
 * A browser that is watching can stay silent here for as long as I don't move,
 * because it has told the page all it knows. Then the last position is the one of now.
 */
export function getDevicePosition(): Promise<DevicePosition> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new LocationError("unavailable"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({ ...roundCoordinates(coords), accuracy: coords.accuracy }),
      (error) => {
        if (error.code === error.PERMISSION_DENIED)
          reject(new LocationError("denied"));
        else if (watched) resolve(watched);
        else reject(new LocationError("unavailable"));
      },
      {
        enableHighAccuracy: true,
        timeout: watched ? PATIENCE_WHEN_WATCHED_MS : PATIENCE_MS,
        maximumAge: 5_000,
      },
    );
  });
}
