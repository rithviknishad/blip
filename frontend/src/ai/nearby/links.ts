import type { Found } from "@/ai/nearby/state";

/**
 * The place on Google Maps, for its photos, ratings and hours. Only a tap opens it, and
 * then Google learns about this one place (ADR 0011).
 *
 * The form with the position in the path is not in Google's documentation. The one that
 * is, `search/?api=1&query=`, takes words only: with a position in them it went to a place
 * of that name in another city.
 */
export function googleUrl({ name, latitude, longitude }: Found) {
  const at = `${latitude.toFixed(6)},${longitude.toFixed(6)}`;
  return `https://www.google.com/maps/search/${encodeURIComponent(name)}/@${at},18z`;
}
