import {
  cellAt,
  cellBounds,
  cellsIn,
  cellsWithin,
  neighbours,
} from "@/map/areas";
import type { Cell } from "@/types/area/area";
import sampleWorld from "@contracts/sample-world.json";
import { describe, expect, it } from "vitest";

const at = (latitude: number, longitude: number) => ({ latitude, longitude });

describe("cellAt", () => {
  it("knows the cell of the sample world, as the contract names it", () => {
    expect(cellAt(sampleWorld.position)).toBe("10/728/483");
  });

  it.each([
    ["the middle of the map", at(0, 0), "10/512/512"],
    ["the far west", at(0, -180), "10/0/512"],
    ["the date line from the west", at(0, 180), "10/0/512"],
    ["one turn too far", at(0, 190), cellAt(at(0, -170))],
    ["the north pole", at(90, 0), "10/512/0"],
    ["the south pole", at(-90, 0), "10/512/1023"],
  ])("%s", (_name, spot, cell) => {
    expect(cellAt(spot)).toBe(cell);
  });
});

describe("cellBounds", () => {
  it.each(["10/728/483", "10/0/0", "10/1023/1023", "10/518/352"] as Cell[])(
    "%s holds its own middle, and nothing else",
    (cell) => {
      const { west, south, east, north } = cellBounds(cell);
      expect(cellAt(at((south + north) / 2, (west + east) / 2))).toBe(cell);
      expect(cellsIn(cellBounds(cell))).toEqual([cell]);
    },
  );

  it("is about 27 km wide in the Alps", () => {
    const { west, east, south } = cellBounds(cellAt(at(46.62, 10.6)));
    const km = (east - west) * 111.32 * Math.cos((south * Math.PI) / 180);
    expect(km).toBeCloseTo(26.9, 0);
  });
});

describe("cellsIn", () => {
  it("counts a cell that is only touched on the inside", () => {
    const { west, south, east, north } = cellBounds("10/518/352");
    const wider = { west, south, east: east + 0.01, north: north + 0.01 };
    expect(cellsIn(wider)).toEqual([
      "10/518/351",
      "10/519/351",
      "10/518/352",
      "10/519/352",
    ]);
  });

  it("goes over the date line", () => {
    const { south, north } = cellBounds("10/0/512");
    expect(cellsIn({ west: 179.9, south, east: -179.9, north })).toEqual([
      "10/1023/512",
      "10/0/512",
    ]);
  });

  it("stops at the end of the map", () => {
    const top = cellsIn({ west: 0, south: 85.04, east: 0.1, north: 90 });
    expect(top).toEqual(["10/512/0"]);
  });
});

describe("cellsWithin", () => {
  // The same cities are in backend/blip/area/tests/test_cells.py.
  it.each([
    [
      "Lisbon, near a corner",
      at(38.7223, -9.1393),
      ["10/486/392", "10/485/392", "10/486/391", "10/485/391"],
    ],
    [
      "Madrid, near an edge",
      at(40.4168, -3.7038),
      ["10/501/386", "10/501/385"],
    ],
    ["Rome, in the middle", at(41.8933, 12.4829), ["10/547/380"]],
  ])("%s", (_name, spot, cells) => {
    expect(cellsWithin(spot, 12_000)).toEqual(cells);
  });

  it("measures in metres on the ground", () => {
    const { west, south, north } = cellBounds("10/518/352");
    const middle = (south + north) / 2;
    const metres = (from: number) =>
      from * 111_320 * Math.cos((middle * Math.PI) / 180);
    const spot = at(middle, west + 0.1);
    expect(cellsWithin(spot, metres(0.099))).toEqual(["10/518/352"]);
    expect(cellsWithin(spot, metres(0.101))).toEqual([
      "10/518/352",
      "10/517/352",
    ]);
  });

  it("goes over the date line, and stops at the end of the map", () => {
    expect(cellsWithin(at(0.1, -179.99), 5000)).toEqual([
      "10/0/511",
      "10/1023/511",
    ]);
    expect(cellsWithin(at(90, 0.1), 0)).toEqual(["10/512/0"]);
  });
});

describe("neighbours", () => {
  it("are the eight around", () => {
    const around = neighbours("10/518/352");
    expect(around).toHaveLength(8);
    expect(around).toContain("10/517/351");
    expect(around).toContain("10/519/353");
    expect(around).not.toContain("10/518/352");
  });

  it("go around the Earth, but not over a pole", () => {
    expect(neighbours("10/0/0")).toEqual([
      "10/1023/0",
      "10/1/0",
      "10/1023/1",
      "10/0/1",
      "10/1/1",
    ]);
  });
});
