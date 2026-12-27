/** Visited ground as pictures for the graphics card, near and from far away. */
import { GRID_ZOOM } from "@/map/areas";
import { SIDE, type Visited } from "@/map/visited/cells";
import type { Cell } from "@/types/area/area";

/** At the last level one dot is a whole area. */
export const LAST_LEVEL = Math.log2(SIDE);
/** Dots of the neighbours around each picture, so that no seam shows. */
export const BORDER = 2;
/** Dots on each side of a picture. */
export const PICTURE = SIDE + 2 * BORDER;

/** The name of a tile at a level. At level 0 it is that of an area. */
export const tileAt = (level: number, column: number, row: number): Cell =>
  `${GRID_ZOOM - level}/${column}/${row}`;
const placeOf = (tile: Cell) => {
  const [zoom = 0, column = 0, row = 0] = tile.split("/").map(Number);
  return { level: GRID_ZOOM - zoom, column, row };
};

/** The tile beside another one. There is none past the poles. */
function beside(tile: Cell, dx: number, dy: number): Cell | null {
  const { level, column, row } = placeOf(tile);
  const wide = 2 ** (GRID_ZOOM - level);
  if (row + dy < 0 || row + dy >= wide) return null;
  return tileAt(level, (column + dx + wide) % wide, row + dy);
}

/** Half as fine. One visited dot of four is enough, or a street would fade away. */
function coarser(visited: Visited): Visited {
  const next = new Map<Cell, Uint8Array>();
  for (const [tile, dots] of visited) {
    const { level, column, row } = placeOf(tile);
    const parent = tileAt(level + 1, column >> 1, row >> 1);
    const joined = next.get(parent) ?? new Uint8Array(SIDE * SIDE);
    next.set(parent, joined);
    const [left, top] = [(column & 1) * (SIDE / 2), (row & 1) * (SIDE / 2)];
    dots.forEach((value, i) => {
      if (!value) return;
      const [x, y] = [(i % SIDE) >> 1, Math.floor(i / SIDE) >> 1];
      joined[(top + y) * SIDE + left + x] = 255;
    });
  }
  return next;
}

/** The columns or rows of a picture that the tile on this side fills. */
const span = (side: number): readonly [from: number, to: number] =>
  side < 0
    ? [0, BORDER]
    : side > 0
      ? [PICTURE - BORDER, PICTURE]
      : [BORDER, PICTURE - BORDER];
const SIDES = [-1, 0, 1];

/**
 * The same ground at each level. At level 0 a dot is a cell, and at each next
 * one it is twice as wide. Made when a level is first in view.
 */
export class Levels {
  private readonly dots: Visited[];
  private readonly tiles: ReadonlySet<Cell>[] = [];

  constructor(visited: Visited) {
    this.dots = [visited];
  }

  private dotsAt(level: number): Visited {
    return (this.dots[level] ??= coarser(this.dotsAt(level - 1)));
  }

  /** Every tile that shows something, also of a neighbour just over its edge. */
  tilesAt(level: number): ReadonlySet<Cell> {
    return (this.tiles[level] ??= this.findTiles(level));
  }

  private findTiles(level: number) {
    const found = new Set<Cell>();
    const reaches = (dot: number, side: number) =>
      side < 0 ? dot < BORDER : side > 0 ? dot >= SIDE - BORDER : true;
    for (const [tile, dots] of this.dotsAt(level))
      dots.forEach((value, i) => {
        if (!value) return;
        const [x, y] = [i % SIDE, Math.floor(i / SIDE)];
        for (const dx of SIDES)
          for (const dy of SIDES)
            if (reaches(x, dx) && reaches(y, dy)) {
              const name = beside(tile, dx, dy);
              if (name) found.add(name);
            }
      });
    return found;
  }

  /** Writes a picture into every second byte of `into`, from `first` on. */
  draw(tile: Cell, into: Uint8Array, first: 0 | 1) {
    const dots = this.dotsAt(placeOf(tile).level);
    for (const dy of SIDES)
      for (const dx of SIDES) {
        const name = beside(tile, dx, dy);
        const from = name ? dots.get(name) : undefined;
        const [left, right] = span(dx);
        const [top, bottom] = span(dy);
        for (let y = top; y < bottom; y++)
          for (let x = left; x < right; x++) {
            const column = x - BORDER - dx * SIDE;
            const row = y - BORDER - dy * SIDE;
            into[(y * PICTURE + x) * 2 + first] =
              from?.[row * SIDE + column] ?? 0;
          }
      }
  }
}
