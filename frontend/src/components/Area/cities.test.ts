import { citiesIn, cityOf } from "@/components/Area/cities";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PMTiles } from "pmtiles";
import { expect, it } from "vitest";

/** A real tile of one of the small map files. */
async function tileOf(name: string, z: number, x: number, y: number) {
  const path = join(import.meta.dirname, "../../../tests/fixtures", name);
  const file = readFileSync(path);
  const map = new PMTiles({
    getKey: () => path,
    getBytes: async (offset, length) => ({
      data: new Uint8Array(file.subarray(offset, offset + length)).buffer,
    }),
  });
  return (await map.getZxy(z, x, y))!.data;
}

it("finds the big cities of the world, in English", async () => {
  const cities = citiesIn(await tileOf("world.pmtiles", 2, 2, 1), [2, 2, 1]);
  expect(cityOf(cities, ["10/511/340"])).toBe("London");
  expect(cityOf(cities, ["10/600/422"])).toBe("Cairo");
  // A country is no name for an area.
  expect(cities.map(({ name }) => name)).not.toContain("Egypt");
  expect(cityOf(cities, ["10/542/361"])).toBe("");
  // The first cell counts, and the next ones only when it has none.
  expect(cityOf(cities, ["10/542/361", "10/600/422", "10/511/340"])).toBe(
    "Cairo",
  );
});

it("takes the biggest town of an area, not of the next one", async () => {
  const at = [10, 543, 361] as const;
  const towns = citiesIn(
    await tileOf("areas/10-543-361-20261224.pmtiles", ...at),
    at,
  );
  expect(cityOf(towns, ["10/543/361"])).toBe("Merano - Meran");
  expect(towns.length).toBeGreaterThan(10);
});

it("knows nothing about an empty tile", () => {
  expect(citiesIn(new ArrayBuffer(0), [10, 1, 1])).toEqual([]);
});
