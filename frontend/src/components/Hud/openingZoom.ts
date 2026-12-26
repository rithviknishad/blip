/** Close enough to read the streets around the user. */
export const CLOSEST = 15.5;
/** Far enough for a town. Farther out the buildings are gone. */
export const FARTHEST = 12.5;
/** How far from the middle the mission stands, as a part of the shorter side. */
const REACH = 0.36;
/** Metres for each pixel at zoom 0 on the equator, with 512 px tiles. */
const METRES_PER_PIXEL = 78_271.517;

/**
 * The zoom that shows the user in the middle and the next mission near the
 * edge, as when a game map opens. Without a mission to show, the streets.
 */
export function openingZoom(
  distance: number | null,
  latitude: number,
  shorterSide: number,
) {
  if (distance === null) return CLOSEST;
  const metresPerPixel = Math.max(distance, 1) / (shorterSide * REACH);
  const zoom = Math.log2(
    (METRES_PER_PIXEL * Math.cos((latitude * Math.PI) / 180)) / metresPerPixel,
  );
  return Math.min(CLOSEST, Math.max(FARTHEST, zoom));
}
