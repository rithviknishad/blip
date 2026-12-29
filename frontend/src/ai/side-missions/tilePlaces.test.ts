import { tilePlaces } from "@/ai/side-missions/tilePlaces";
import { metresBetween } from "@/lib/geo";
import { cellRect } from "@/map/areas";
import { forgetFiles, setUnlocked } from "@/map/tiles";
import sampleWorld from "@contracts/sample-world.json";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("maplibre-gl", () => ({ addProtocol: vi.fn() }));
// The map file of the browser tests, without a server.
vi.mock("@/map/firstTiles", () => ({
  KeptSource: class {
    getKey = () => "map";
    getBytes = async (offset: number, length: number) => {
      const file = join(
        import.meta.dirname,
        "../../../tests/fixtures/map.pmtiles",
      );
      const bytes = readFileSync(file).subarray(offset, offset + length);
      return { data: new Uint8Array(bytes).buffer };
    };
  },
}));

const here = sampleWorld.position;
const unlock = () =>
  setUnlocked([{ rect: cellRect("10/728/483"), url: "map.pmtiles" }]);

beforeEach(() => {
  forgetFiles();
  setUnlocked([]);
});

it("finds nice places with a name, the closest first, and no others", async () => {
  unlock();
  const places = await tilePlaces(here, 1500);
  expect(places.length).toBeGreaterThan(3);
  const away = places.map((place) => metresBetween(here, place));
  expect(away).toEqual([...away].sort((a, b) => a - b));
  expect(Math.max(...away)).toBeLessThanOrEqual(1500);
  for (const { name, category, osm_id } of places) {
    expect(name).not.toBe("");
    expect(["outdoors", "culture", "food", "shop"]).toContain(category);
    expect(osm_id).toMatch(/^tile\//);
  }
  // The edges of the tiles overlap, and each place is there once.
  expect(new Set(places.map(({ osm_id }) => osm_id)).size).toBe(places.length);
});

it("finds nothing where the ground is locked", async () => {
  expect(await tilePlaces(here, 1500)).toEqual([]);
});

it("finds any other kind that is asked for, with what the map knows of it", async () => {
  unlock();
  const food = new Set(["restaurant", "cafe", "fast_food"]);
  const places = await tilePlaces(here, 3000, undefined, {
    categoryOf: (kind) => (food.has(kind) ? "food" : null),
  });
  expect(places.length).toBeGreaterThan(0);
  for (const { kind, category } of places) {
    expect(food).toContain(kind);
    expect(category).toBe("food");
  }
});

it("reads no more than it needs", async () => {
  unlock();
  const near = await tilePlaces(here, 700);
  const all = await tilePlaces(here, 1500);
  expect(near).toEqual(
    all.filter((place) => metresBetween(here, place) <= 700),
  );
});
