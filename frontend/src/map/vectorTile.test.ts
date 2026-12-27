import {
  cutTile,
  readTile,
  textOf,
  type Box,
  type VectorTile,
} from "@/map/vectorTile";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PMTiles } from "pmtiles";
import { beforeAll, describe, expect, it } from "vitest";

/** A real tile of the zoom 9 above two areas in the Alps. */
let tile: VectorTile;
beforeAll(async () => {
  const path = join(
    import.meta.dirname,
    "../../tests/fixtures/areas/10-542-361-20261224.pmtiles",
  );
  const file = readFileSync(path);
  const alps = new PMTiles({
    getKey: () => path,
    getBytes: async (offset, length) => ({
      data: new Uint8Array(file.subarray(offset, offset + length)).buffer,
    }),
  });
  tile = readTile((await alps.getZxy(9, 271, 180))!.data);
});

const layerOf = (of: VectorTile, name: string) => {
  const layer = of.find((one) => new TextDecoder().decode(one.name) === name);
  if (!layer) throw new Error(`No layer ${name}`);
  return layer;
};
const cut = (how: Parameters<typeof cutTile>[1]) =>
  readTile(cutTile(tile, how));
const partsOf = (of: VectorTile, name: string, type: number) =>
  layerOf(of, name)
    .features.filter((feature) => feature.type === type)
    .flatMap(({ parts }) => parts);
const lengthOf = (lines: number[][]) => {
  let sum = 0;
  for (const line of lines)
    for (let i = 2; i < line.length; i += 2)
      sum += Math.hypot(line[i]! - line[i - 2]!, line[i + 1]! - line[i - 1]!);
  return sum;
};
/** How many rings a spot is in. An odd number is inside. */
const depthAt = (rings: number[][], x: number, y: number) => {
  let odd = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
      const [x1, y1, x2, y2] = [ring[i]!, ring[i + 1]!, ring[j]!, ring[j + 1]!];
      if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1)
        odd = !odd;
    }
  return odd;
};
/** Spots all over a tile that lie on no edge. */
const spots = Array.from({ length: 400 }, (_, i) => [
  (i % 20) * 204.8 + 101.37,
  Math.floor(i / 20) * 204.8 + 99.61,
]) as [number, number][];

describe("readTile", () => {
  it("reads one layer, and is the same as in the whole tile", () => {
    const whole = cutTile(tile, {});
    const roads = readTile(whole, "roads");
    expect(roads).toHaveLength(1);
    expect(roads[0]).toEqual(layerOf(readTile(whole), "roads"));
    expect(readTile(whole, "nothing")).toEqual([]);
  });

  it("gives the values as text", () => {
    const values = layerOf(tile, "roads").values.map(textOf);
    expect(values).toContain("major_road");
    expect(textOf(new Uint8Array([56, 1]))).toBe("true");
    expect(textOf(new Uint8Array([56, 0]))).toBe("false");
    // A number: nothing that a street is asked for.
    expect(textOf(new Uint8Array([40, 7]))).toBe("");
  });
});

describe("cutTile", () => {
  it("writes the whole tile as it was read", () => {
    const again = cut({});
    for (const name of ["earth", "landuse", "roads"]) {
      const [old, now] = [layerOf(tile, name), layerOf(again, name)];
      expect(now.extent).toBe(old.extent);
      expect(now.version).toBe(old.version);
      expect(now.features).toHaveLength(old.features.length);
    }
    // Every road still has its own words, though each word is written once.
    const words = (of: VectorTile) => {
      const { features, keys, values } = layerOf(of, "roads");
      return features.map(({ tags }) =>
        tags.map((at, i) =>
          new TextDecoder().decode((i % 2 ? values : keys)[at]),
        ),
      );
    };
    expect(words(again)).toEqual(words(tile));
  });

  it("keeps only what lies in the unlocked quarter", () => {
    const quarter: Box = [0, 0.5, 0.5, 1];
    const part = cut({ keep: [quarter] });
    const everyPoint = part.flatMap(({ features }) =>
      features.flatMap(({ parts }) => parts.flat()),
    );
    // To the left and below, the tile goes on into the next one.
    everyPoint.forEach((at, i) => {
      expect(at).toBeGreaterThanOrEqual(i % 2 ? 2048 : -128);
      expect(at).toBeLessThanOrEqual(i % 2 ? 4096 + 128 : 2048);
    });
    const [before, after] = [
      partsOf(tile, "landuse", 3),
      partsOf(part, "landuse", 3),
    ];
    expect(after.length).toBeGreaterThan(10);
    for (const [x, y] of spots)
      expect(depthAt(after, x, y)).toBe(
        x < 2048 && y > 2048 && depthAt(before, x, y),
      );
  });

  it("does not break a road where two unlocked parts meet", () => {
    const left: Box = [0.25, 0.25, 0.5, 0.75];
    const right: Box = [0.5, 0.25, 0.75, 0.75];
    const both = partsOf(cut({ keep: [left, right] }), "roads", 2);
    const one = partsOf(cut({ keep: [[0.25, 0.25, 0.75, 0.75]] }), "roads", 2);
    expect(one.length).toBeGreaterThan(10);
    expect(both).toHaveLength(one.length);
    expect(lengthOf(both) / lengthOf(one)).toBeCloseTo(1, 3);
  });

  it("makes a piece bigger", () => {
    // The third column and the first row of the tiles two zooms further in.
    const piece = cut({ piece: [0.5, 0, 0.75, 0.25] });
    const [before, after] = [
      partsOf(tile, "landuse", 3),
      partsOf(piece, "landuse", 3),
    ];
    for (const [x, y] of spots)
      expect(depthAt(after, x, y)).toBe(depthAt(before, x / 4 + 2048, y / 4));
  });

  it("leaves out names, and nothing else", () => {
    const quiet = cut({ nameless: [[0, 0, 1, 0.5]] });
    // A tile also has names beyond its edge, which MapLibre does not draw.
    const inTile = (of: VectorTile) =>
      partsOf(of, "places", 1).filter((spot) =>
        spot.every((at) => at >= 0 && at < 4096),
      );
    const lower = inTile(tile).filter(([, y]) => y! >= 2048);
    expect(inTile(quiet)).toEqual(lower);
    expect(lower.length).toBeGreaterThan(0);
    expect(lower.length).toBeLessThan(inTile(tile).length);
    expect(layerOf(quiet, "roads").features).toHaveLength(
      layerOf(tile, "roads").features.length,
    );
  });

  it("is empty where nothing is kept", () => {
    expect(cutTile(tile, { keep: [] }).byteLength).toBe(0);
  });
});
