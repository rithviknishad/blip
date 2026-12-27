import { metresBetween } from "@/lib/geo";
import {
  geoJsonOf,
  isVisited,
  NEAR_M,
  NOWHERE,
  packed,
  SIDE,
  spotOf,
  spotsNear,
  squareKilometres,
  unpacked,
  visit,
  type Visited,
} from "@/map/visited/cells";
import type { Coordinates } from "@/types/place/place";
import sampleWorld from "@contracts/sample-world.json";
import { describe, expect, it } from "vitest";

const at = (latitude: number, longitude: number) => ({ latitude, longitude });
const names = (spots: Iterable<readonly [string, number]>) =>
  Array.from(spots, ([area, cell]) => `${area} ${cell}`).sort();
const after = (...positions: Coordinates[]) =>
  visit(NOWHERE, positions.flatMap(spotsNear)).visited;
const cellsOf = (visited: Visited) =>
  [...visited.values()].reduce((sum, cells) => sum + packed(cells).length, 0);

/** Metres to the north and the east, which is enough for a few hundred. */
const moved = ({ latitude, longitude }: Coordinates, north: number, east = 0) =>
  at(
    latitude + north / 111_195,
    longitude + east / (111_195 * Math.cos((latitude * Math.PI) / 180)),
  );

describe("the cells around a position", () => {
  it("are those within 40 m, and no other, wherever it is", () => {
    // Always the same spots, spread over the Earth and over their cells.
    for (let i = 0; i < 200; i++) {
      const spot = at(((i * 37.77) % 150) - 75, ((i * 91.31) % 360) - 180);
      const lit = names(spotsNear(spot));
      expect(lit).toContain(names([spotOf(spot)])[0]);
      const reached = new Set<string>();
      for (let angle = 0; angle < 360; angle += 1) {
        const [north, east] = [
          Math.cos((angle * Math.PI) / 180),
          Math.sin((angle * Math.PI) / 180),
        ];
        // Whatever lies closer is lit.
        const near = NEAR_M - 0.5;
        const inside = spotOf(moved(spot, north * near, east * near));
        expect(lit).toContain(names([inside])[0]);
        // Far north a cell is so small that a whole one can lie in between.
        for (const far of [0, NEAR_M / 2, NEAR_M + 0.5]) {
          const there = spotOf(moved(spot, north * far, east * far));
          reached.add(names([there])[0]!);
        }
      }
      // And nothing that no step of 40 m reaches.
      expect([...reached]).toEqual(expect.arrayContaining(lit));
    }
    // Half a second, and ten times as long on a busy machine.
  }, 30_000);

  it("hold every place within 40 m, so a place I stand at is discovered", () => {
    for (const place of sampleWorld.places)
      for (let angle = 0; angle < 360; angle += 10) {
        const me = moved(
          place,
          38 * Math.cos((angle * Math.PI) / 180),
          38 * Math.sin((angle * Math.PI) / 180),
        );
        expect(metresBetween(me, place)).toBeLessThan(NEAR_M);
        expect(isVisited(after(me), place)).toBe(true);
      }
  });

  it("go on over the date line, and end at the poles", () => {
    const areas = (position: Coordinates) => [...after(position).keys()].sort();
    expect(areas(at(10, 179.9999))).toEqual(["10/0/483", "10/1023/483"]);
    expect(areas(at(10, -179.9999))).toEqual(["10/0/483", "10/1023/483"]);
    expect(areas(at(89, 1))).toEqual(["10/514/0"]);
    expect(areas(at(-89, 1))).toEqual(["10/514/1023"]);
  });
});

describe("visit", () => {
  const spots = spotsNear(sampleWorld.position);

  it("says what is new, once, and leaves the old map as it was", () => {
    const first = visit(NOWHERE, spots);
    expect(first.added).toEqual(spots);
    expect(NOWHERE.size).toBe(0);
    const again = visit(first.visited, spots);
    expect(again.added).toEqual([]);
    expect(again.visited).toBe(first.visited);
    const [area] = spotOf(sampleWorld.position);
    const further = visit(first.visited, [[area, 5]]);
    expect(first.visited.get(area)![5]).toBe(0);
    expect(further.visited.get(area)![5]).toBe(255);
  });
});

describe("what is saved", () => {
  it("is a list of numbers, and comes back the same", () => {
    const visited = after(...sampleWorld.places);
    expect(cellsOf(visited)).toBeGreaterThan(5);
    for (const cells of visited.values()) {
      const numbers = packed(cells);
      expect(numbers).toBeInstanceOf(Uint16Array);
      expect(unpacked(numbers)).toEqual(cells);
    }
  });

  it("stays under 2 MB in a year", () => {
    // 50 km a day, and never the same street twice: more than anyone sees by
    // walking and driving for a year.
    const start = at(9.97, 76.28);
    const cells = new Set<string>();
    for (let metres = 0; metres <= 10_000; metres += 10)
      for (const name of names(
        spotsNear(moved(start, metres * 0.8, metres * 0.6)),
      ))
        cells.add(name);
    const bytes = packed(new Uint8Array(SIDE * SIDE).fill(255)).byteLength;
    const each = bytes / (SIDE * SIDE);
    expect((cells.size / 10) * 50 * 365 * each).toBeLessThan(2_000_000);
  });
});

describe("the size", () => {
  it("is the sum of the cells", () => {
    // A cell is 305.7 m wide at the equator, and half as wide at 60 degrees.
    const one = (latitude: number) =>
      squareKilometres(visit(NOWHERE, [spotOf(at(latitude, 20))]).visited);
    expect(one(0.0001)).toBeCloseTo(0.1529 ** 2, 4);
    expect(one(60)).toBeCloseTo(0.0764 ** 2, 4);
    expect(squareKilometres(NOWHERE)).toBe(0);
    const visited = after(...sampleWorld.places);
    expect(squareKilometres(visited)).toBeCloseTo(
      cellsOf(visited) * one(9.97),
      2,
    );
  });
});

describe("the file", () => {
  it("has one square for each cell, around where I was", () => {
    const { places } = sampleWorld;
    const visited = after(...places);
    const file = geoJsonOf(visited);
    expect(file.type).toBe("FeatureCollection");
    expect(file.features).toHaveLength(cellsOf(visited));
    expect(new Set(file.features.map(({ id }) => id)).size).toBe(
      file.features.length,
    );
    for (const { latitude, longitude } of places) {
      const around = file.features.filter(({ geometry }) => {
        const [ring] = geometry.coordinates as [[number, number][]];
        const [west, south] = ring[0]!;
        const [east, north] = ring[2]!;
        return (
          west <= longitude &&
          longitude < east &&
          south <= latitude &&
          latitude < north
        );
      });
      expect(around).toHaveLength(1);
      // The ID is that of the map tile, which other programs know.
      const [zoom, x, y] = String(around[0]!.id).split("/").map(Number);
      expect(zoom).toBe(18);
      expect(x).toBe(Math.floor(((longitude + 180) / 360) * 2 ** 18));
      expect(y).toBeGreaterThan(61_000);
    }
  });

  it("draws each square closed and against the clock, as the format asks", () => {
    for (const { geometry } of geoJsonOf(after(sampleWorld.position))
      .features) {
      const [ring] = geometry.coordinates as [[number, number][]];
      expect(ring).toHaveLength(5);
      expect(ring[4]).toEqual(ring[0]);
      const twiceTheArea = ring
        .slice(1)
        .reduce((sum, [x, y], i) => sum + ring[i]![0] * y - x * ring[i]![1], 0);
      expect(twiceTheArea).toBeGreaterThan(0);
    }
  });
});
