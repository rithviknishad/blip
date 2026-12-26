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

/**
 * Asks the device once where it is. Call it only from a tap: the first call
 * makes the browser ask for permission.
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
      (error) =>
        reject(
          new LocationError(
            error.code === error.PERMISSION_DENIED ? "denied" : "unavailable",
          ),
        ),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 5_000 },
    );
  });
}
