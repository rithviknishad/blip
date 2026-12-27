import { placesOf, seenNow, unused } from "@/components/Area/auto/rules";
import { cellAt, cellBounds } from "@/map/areas";
import { db } from "@/mocks/server";
import type { AreaRead, Cell } from "@/types/area/area";
import { describe, expect, it } from "vitest";

const DAY = 24 * 60 * 60_000;
const NOW = Date.UTC(2027, 5, 1);
const area = (cell: Cell, patch: Partial<AreaRead> = {}): AreaRead => ({
  ...db.state.areas[0]!,
  id: cell,
  cell,
  is_home: false,
  ...patch,
});
const [A, B] = ["10/542/361", "10/543/361"] as const;
const placeIn = (cell: Cell) => {
  const { north, west } = cellBounds(cell);
  const spot = { latitude: north - 0.05, longitude: west + 0.05 };
  return { ...db.state.places[0]!, id: `in ${cell}`, ...spot };
};

describe("an area that is of no use here", () => {
  const seen = { [A]: NOW - 61 * DAY, [B]: NOW - 59 * DAY };
  const areas = [area(A), area(B), area("10/1/2")];

  it("came by itself, and was not looked at for 60 days", () => {
    expect(unused({ seen }, areas, [], NOW)).toEqual([areas[0]]);
    // One that I asked for is not there at all.
    expect(unused({ seen: {} }, areas, [], NOW)).toEqual([]);
  });

  it("is not the home, and holds no place", () => {
    const home = area(A, { is_home: true });
    expect(unused({ seen }, [home], [], NOW)).toEqual([]);
    expect(unused({ seen }, areas, [placeIn(A)], NOW)).toEqual([]);
    expect(unused({ seen }, areas, [placeIn(B)], NOW)).toEqual([areas[0]]);
  });
});

it("notes once a day what I look at, and only of those", () => {
  const seen = { [A]: NOW - 2 * DAY, [B]: NOW - DAY / 2 };
  expect(seenNow({ seen }, [A, A, B, "10/1/2"], NOW)).toEqual({
    ...seen,
    [A]: NOW,
  });
  expect(seenNow({ seen }, [B, "10/1/2"], NOW)).toBeNull();
});

it("knows the place of each mission that has one", () => {
  const { missions, places } = db.state;
  const found = placesOf(missions, places);
  expect(found).toHaveLength(missions.filter(({ place }) => place).length);
  for (const [id, place] of found) {
    expect(missions.find((mission) => mission.id === id)?.place).toBe(place.id);
    expect(cellAt(place)).toBe("10/728/483");
  }
  // One whose place is not here yet is left for later.
  expect(placesOf(missions, [])).toEqual([]);
});
