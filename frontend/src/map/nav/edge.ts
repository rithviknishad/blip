/** Where the edge arrow may sit, and where it goes. Pure, so it is tested alone. */

export interface Point {
  x: number;
  y: number;
}

/** A rectangle in pixels from the top left corner of the map. */
export interface Area {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Parts of the map that a panel covers, in pixels from each edge. */
export interface FreeInsets {
  left: number;
  bottom: number;
}

export interface EdgeArrowPlacement extends Point {
  /** Degrees on the screen, 0 is up, 90 is right. */
  angle: number;
}

/** Room kept free on each side: left, top, right, bottom. */
const PHONE = { left: 68, top: 170, right: 124, bottom: 170 };
const DOCKED = { left: 456, top: 130, right: 68, bottom: 110 };
/** A panel's own minimum on the left and at the bottom. */
const PANEL_LEFT = 68;
const PANEL_BOTTOM = 44;

/**
 * The rectangle the arrow may use. A panel can need more room on the left and
 * at the bottom than the default, so the larger of the two wins.
 */
export function freeArea({
  size,
  insets,
  docked,
}: {
  size: { width: number; height: number };
  insets: FreeInsets;
  docked: boolean;
}): Area {
  const base = docked ? DOCKED : PHONE;
  let left = Math.max(base.left, insets.left + PANEL_LEFT);
  let right = size.width - base.right;
  let top = base.top;
  let bottom =
    size.height - Math.max(base.bottom, insets.bottom + PANEL_BOTTOM);
  // With no room left, both edges sit in the middle, so the arrow never
  // points away from the target.
  if (right < left) left = right = (left + right) / 2;
  if (bottom < top) top = bottom = (top + bottom) / 2;
  return { left, top, right, bottom };
}

/**
 * Where the arrow sits for a target. Null when the target is inside the area,
 * because then the map shows it and no arrow is needed. Otherwise the arrow
 * sits where the ray from the middle of the area, along `angle`, meets the
 * area's border. A `point` of null means the target is off the map.
 */
export function edgeArrow({
  point,
  area,
  angle,
}: {
  point: Point | null;
  area: Area;
  angle: number;
}): EdgeArrowPlacement | null {
  if (
    point &&
    point.x >= area.left &&
    point.x <= area.right &&
    point.y >= area.top &&
    point.y <= area.bottom
  )
    return null;

  const radians = (angle * Math.PI) / 180;
  const dx = Math.sin(radians);
  const dy = -Math.cos(radians);
  const centreX = (area.left + area.right) / 2;
  const centreY = (area.top + area.bottom) / 2;
  const halfWidth = (area.right - area.left) / 2;
  const halfHeight = (area.bottom - area.top) / 2;
  const toSideX = Math.abs(dx) > 1e-9 ? halfWidth / Math.abs(dx) : Infinity;
  const toSideY = Math.abs(dy) > 1e-9 ? halfHeight / Math.abs(dy) : Infinity;
  const reach = Math.min(toSideX, toSideY);

  return {
    x: centreX + dx * reach,
    y: centreY + dy * reach,
    angle,
  };
}
