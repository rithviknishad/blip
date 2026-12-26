import type { Rect } from "@/map/areas";

/** Unlocked ground, whatever areas it came from. */
export interface Ground {
  /**
   * Every rectangle that fits in and cannot grow, biggest first. They overlap,
   * so a spot between two neighbours is deep inside one of them. An edge that is
   * drawn for each of them is then an edge of the whole ground.
   */
  large: readonly Rect[];
  /** The same ground cut into rectangles that do not overlap. */
  apart: readonly Rect[];
}

const sorted = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);

/**
 * Joins areas that touch. Cells lie on the grid, but the city file of an old
 * installation may end anywhere, so this works with any rectangles.
 */
export function joined(rects: readonly Rect[]): Ground {
  const xs = sorted(rects.flatMap(([left, , right]) => [left, right]));
  const ys = sorted(rects.flatMap(([, top, , bottom]) => [top, bottom]));
  const wide = Math.max(0, xs.length - 1);
  // One entry for each field between the lines through all edges.
  const open = ys
    .slice(1)
    .map((bottom, row) =>
      xs
        .slice(1)
        .map((right, column) =>
          rects.some(
            (r) =>
              r[0] <= xs[column]! &&
              r[1] <= ys[row]! &&
              r[2] >= right &&
              r[3] >= bottom,
          ),
        ),
    );
  const rowIsOpen = (row: number, from: number, to: number) =>
    open[row]?.slice(from, to).every(Boolean) ?? false;
  /** Fields side by side that are open, as `[from, to]` without the last. */
  const runs = (row: readonly boolean[]) => {
    const found: [number, number][] = [];
    for (let from = 0; from < wide; from++) {
      if (!row[from]) continue;
      let to = from;
      while (row[to]) to++;
      found.push([from, to]);
      from = to;
    }
    return found;
  };

  const large: Rect[] = [];
  const apart: Rect[] = [];
  open.forEach((row, top) => {
    for (const [from, to] of runs(row)) {
      // Already part of the same run above.
      const above = open[top - 1];
      const goesOn = (r: number) =>
        rowIsOpen(r, from, to) && !open[r]![from - 1] && !open[r]![to];
      if (!above || !goesOn(top - 1)) {
        let past = top + 1;
        while (goesOn(past)) past++;
        apart.push([xs[from]!, ys[top]!, xs[to]!, ys[past]!]);
      }
    }
    let all: readonly boolean[] = row;
    for (let last = top; last < open.length; last++) {
      all = all.map((is, column) => is && open[last]![column]!);
      for (const [from, to] of runs(all))
        if (!rowIsOpen(top - 1, from, to) && !rowIsOpen(last + 1, from, to))
          large.push([xs[from]!, ys[top]!, xs[to]!, ys[last + 1]!]);
    }
  });
  const size = (r: Rect) => (r[2] - r[0]) * (r[3] - r[1]);
  return { large: large.sort((a, b) => size(b) - size(a)), apart };
}

export const overlaps = (a: Rect, b: Rect) =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

export const contains = (outer: Rect, inner: Rect) =>
  outer[0] <= inner[0] &&
  outer[1] <= inner[1] &&
  outer[2] >= inner[2] &&
  outer[3] >= inner[3];
