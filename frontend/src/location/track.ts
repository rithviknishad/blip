/**
 * A track is a list of positions, one a second, to test arrivals with. Those in
 * `tests/fixtures/tracks/` are invented. Never put a real one in the repo.
 */
import type { Fix } from "@/location/arrival";

export interface Track {
  note: string;
  /** ISO 8601 with an offset. */
  starts_at: string;
  /** Missions of the sample world by `key`, in the order of arrival. */
  arrivals: string[];
  /** Seconds since the start, latitude, longitude, accuracy in metres. */
  fixes: [number, number, number, number][];
}

export function fixesOf({ starts_at, fixes }: Track): Fix[] {
  const start = Date.parse(starts_at);
  return fixes.map(([seconds, latitude, longitude, accuracy]) => ({
    at: start + seconds * 1000,
    latitude,
    longitude,
    accuracy,
  }));
}
