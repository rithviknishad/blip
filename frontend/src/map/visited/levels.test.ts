import { NOWHERE, SIDE, visit, type Spot } from "@/map/visited/cells";
import { BORDER, LAST_LEVEL, Levels, PICTURE } from "@/map/visited/levels";
import type { Cell } from "@/types/area/area";
import { describe, expect, it } from "vitest";

const levels = (...spots: Spot[]) => new Levels(visit(NOWHERE, spots).visited);
const cell = (column: number, row: number) => row * SIDE + column;

/** The dots that are lit in a picture, counted from the corner of its tile. */
function lit(all: Levels, tile: Cell, first: 0 | 1 = 0) {
  const dots = new Uint8Array(PICTURE * PICTURE * 2);
  all.draw(tile, dots, first);
  const found: string[] = [];
  dots.forEach((value, i) => {
    if (!value) return;
    expect(i % 2).toBe(first);
    const dot = i >> 1;
    const [x, y] = [dot % PICTURE, Math.floor(dot / PICTURE)];
    found.push(`${x - BORDER},${y - BORDER}`);
  });
  return found;
}

describe("Levels", () => {
  it("draws the cells of an area, into one half of the picture", () => {
    const all = levels(["10/728/483", cell(40, 7)]);
    expect([...all.tilesAt(0)]).toEqual(["10/728/483"]);
    expect(lit(all, "10/728/483")).toEqual(["40,7"]);
    expect(lit(all, "10/728/483", 1)).toEqual(["40,7"]);
    expect(lit(all, "10/727/483")).toEqual([]);
  });

  it("shows the edge of a neighbour, so that no seam is seen", () => {
    const all = levels(["10/728/483", cell(SIDE - 1, 7)]);
    expect([...all.tilesAt(0)].sort()).toEqual(["10/728/483", "10/729/483"]);
    expect(lit(all, "10/729/483")).toEqual(["-1,7"]);
    // At a corner, three more areas show it.
    const corner = levels(["10/728/483", cell(0, 0)]);
    expect([...corner.tilesAt(0)].sort()).toEqual([
      "10/727/482",
      "10/727/483",
      "10/728/482",
      "10/728/483",
    ]);
    expect(lit(corner, "10/727/482")).toEqual([`${SIDE},${SIDE}`]);
    // Two cells away it does not reach over any more.
    expect(levels(["10/728/483", cell(2, 2)]).tilesAt(0).size).toBe(1);
  });

  it("goes on over the date line, and ends at the poles", () => {
    const all = levels(["10/1023/0", cell(SIDE - 1, 0)]);
    expect([...all.tilesAt(0)].sort()).toEqual(["10/0/0", "10/1023/0"]);
    expect(lit(all, "10/0/0")).toEqual(["-1,0"]);
  });

  it("joins two by two, and keeps a single cell to the last level", () => {
    const all = levels(
      ["10/729/483", cell(4, 6)],
      ["10/729/483", cell(5, 7)],
      ["10/729/483", cell(6, 6)],
    );
    // 10/729/483 is the right lower quarter of 9/364/241.
    const half = SIDE / 2;
    expect(lit(all, "9/364/241")).toEqual([
      `${half + 2},${half + 3}`,
      `${half + 3},${half + 3}`,
    ]);
    const [last] = all.tilesAt(LAST_LEVEL);
    expect(last).toBe("2/2/1");
    // There, a dot is a whole area: 729 is 2 times 256 and 217 more.
    expect(lit(all, last!)).toEqual(["217,227"]);
  });
});
