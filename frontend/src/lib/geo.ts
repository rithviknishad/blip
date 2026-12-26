import type { Coordinates } from "@/types/place/place";

const EARTH_RADIUS_M = 6_371_000;
const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** Metres in a straight line. */
export function metresBetween(a: Coordinates, b: Coordinates) {
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) *
      Math.cos(rad(b.latitude)) *
      Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Direction from `a` to `b` in degrees: 0 is north, 90 is east. */
export function bearingBetween(a: Coordinates, b: Coordinates) {
  const dLng = rad(b.longitude - a.longitude);
  const [lat1, lat2] = [rad(a.latitude), rad(b.latitude)];
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}
