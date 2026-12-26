import type { Rect } from "@/map/areas";
import { contains, joined, overlaps } from "@/map/ground";
import { describe, expect, it } from "vitest";

const cell = (x: number, y: number): Rect => [x, y, x + 1, y + 1];
const size = (rects: readonly Rect[]) =>
  rects.reduce((sum, r) => sum + (r[2] - r[0]) * (r[3] - r[1]), 0);

describe("joined", () => {
  it("is nothing without areas", () => {
    expect(joined([])).toEqual({ large: [], apart: [] });
  });

  it("makes one rectangle of two neighbours, and two of two strangers", () => {
    expect(joined([cell(5, 5), cell(6, 5)])).toEqual({
      large: [[5, 5, 7, 6]],
      apart: [[5, 5, 7, 6]],
    });
    expect(joined([cell(5, 5), cell(7, 5)]).large).toHaveLength(2);
    // Only a corner in common is not a way through.
    expect(joined([cell(5, 5), cell(6, 6)]).large).toHaveLength(2);
  });

  it("covers a corner of three areas with overlapping rectangles", () => {
    const { large, apart } = joined([cell(0, 0), cell(1, 0), cell(0, 1)]);
    expect(large).toHaveLength(2);
    expect(large).toContainEqual([0, 0, 2, 1]);
    expect(large).toContainEqual([0, 0, 1, 2]);
    // Every inner border is in the middle of a rectangle, not at its edge.
    expect(large.some((r) => contains(r, [0.9, 0.2, 1.1, 0.8]))).toBe(true);
    expect(large.some((r) => contains(r, [0.2, 0.9, 0.8, 1.1]))).toBe(true);
    expect(size(apart)).toBe(3);
  });

  it("joins a city file that ends between two lines of the grid", () => {
    const city: Rect = [0.5, 0.25, 1.5, 0.75];
    const { large, apart } = joined([cell(0, 0), city]);
    expect(large).toEqual([cell(0, 0), [0, 0.25, 1.5, 0.75]]);
    expect(size(apart)).toBeCloseTo(1.25);
  });

  it("never loses or doubles ground", () => {
    // A ring of eight areas around one that is locked, and one more.
    const ring = [0, 1, 2]
      .flatMap((x) => [0, 1, 2].map((y) => cell(x, y)))
      .filter(([x, y]) => x !== 1 || y !== 1);
    const { large, apart } = joined([...ring, cell(9, 9), cell(9, 9)]);
    expect(size(apart)).toBe(9);
    for (const [index, one] of apart.entries())
      for (const other of apart.slice(index + 1))
        expect(overlaps(one, other)).toBe(false);
    for (const field of ring)
      expect(large.some((r) => contains(r, field))).toBe(true);
    expect(large.some((r) => overlaps(r, cell(1, 1)))).toBe(false);
    expect(large).toHaveLength(5);
  });
});
