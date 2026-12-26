/**
 * A track is a list of positions, one a second, to test arrivals with. Those in
 * `tests/fixtures/tracks/` are invented. The recorder writes the same format, so
 * a real one can be tried here. Never put a real one in the repo.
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

const round = (value: number, digits: number) => Number(value.toFixed(digits));

export function trackOf(fixes: readonly Fix[]): Track {
  const start = fixes[0]?.at ?? 0;
  return {
    note: "",
    starts_at: new Date(start).toISOString(),
    arrivals: [],
    fixes: fixes.map(({ at, latitude, longitude, accuracy }) => [
      round((at - start) / 1000, 1),
      round(latitude, 6),
      round(longitude, 6),
      round(accuracy, 1),
    ]),
  };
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
