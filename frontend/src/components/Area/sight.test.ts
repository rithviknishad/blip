import { sayAbout, sightOf, type Sight } from "@/components/Area/sight";
import { cellBounds, rectOf } from "@/map/areas";
import type { AreaRead, Cell } from "@/types/area/area";
import type { Map as MapLibreMap } from "maplibre-gl";
import { describe, expect, it } from "vitest";

const area = (cell: Cell, patch: Partial<AreaRead> = {}): AreaRead => ({
  id: cell,
  cell,
  name: "",
  state: "ready",
  error: null,
  bytes: 1,
  file: "areas/a.pmtiles",
  is_home: false,
  created_date: "",
  modified_date: "",
  ...patch,
});

/** A spot in a cell, at a share of its width and height. */
function spotIn(cell: Cell, x = 0.5, y = 0.5) {
  const { west, east, north, south } = cellBounds(cell);
  return {
    longitude: west + (east - west) * x,
    latitude: north + (south - north) * y,
  };
}
/** A screen with so many spots in each cell. The middle is in the first one. */
function looking(spots: Record<Cell, number>, zoom = 11): Sight {
  const cells = Object.keys(spots) as Cell[];
  return {
    zoom,
    middle: spotIn(cells[0]!),
    spots: cells.flatMap((cell) =>
      Array.from({ length: spots[cell]! }, (_, i) =>
        spotIn(cell, (i + 0.5) / spots[cell]!),
      ),
    ),
  };
}
const [A, B, C, D, E] = [
  "10/5/5",
  "10/6/5",
  "10/5/6",
  "10/6/6",
  "10/7/5",
] as const;

describe("sayAbout", () => {
  it("offers the cell in the middle", () => {
    expect(sayAbout(looking({ [A]: 100 }), [], null)).toEqual({
      kind: "offer",
      cells: [A],
    });
  });

  it("offers neighbours that fill more than a quarter, the biggest first", () => {
    const at = looking({ [A]: 10, [B]: 25, [C]: 26, [D]: 39 });
    expect(sayAbout(at, [], null)).toEqual({ kind: "offer", cells: [A, D, C] });
    // The middle always counts, and is not named twice.
    expect(sayAbout(looking({ [A]: 60, [B]: 40 }), [], null)?.cells).toEqual([
      A,
      B,
    ]);
  });

  it("asks nothing from far away, or where most is open", () => {
    expect(sayAbout(looking({ [A]: 100 }, 8.99), [], null)).toBeNull();
    expect(sayAbout(looking({ [A]: 100 }, 9), [], null)).not.toBeNull();
    const half = looking({ [A]: 50, [B]: 50 });
    expect(sayAbout(half, [area(B)], null)).toBeNull();
    expect(sayAbout(half, [area(A)], null)).toBeNull();
    // Home in the middle, and a lot of small locked cells around it.
    const wide = looking({ [A]: 20, [B]: 20, [C]: 20, [D]: 20, [E]: 20 });
    expect(sayAbout(wide, [area(A)], null)).toBeNull();
  });

  it("offers only what is locked", () => {
    const at = looking({ [A]: 40, [B]: 60 });
    expect(sayAbout(at, [area(A)], null)).toEqual({
      kind: "offer",
      cells: [B],
    });
  });

  it("says that it is on its way, and does not offer more meanwhile", () => {
    for (const state of ["waiting", "cutting"] as const)
      expect(
        sayAbout(
          looking({ [A]: 50, [B]: 50 }),
          [area(B, { state, file: null })],
          null,
        )?.kind,
      ).toBe("waiting");
    // Somewhere else on the screen it is no reason to say so.
    expect(
      sayAbout(
        looking({ [A]: 90, [B]: 10 }),
        [area(A), area(B, { state: "waiting" })],
        null,
      ),
    ).toBeNull();
  });

  it("says why it failed", () => {
    const failed = area(A, { state: "failed", error: "too_big", file: null });
    expect(sayAbout(looking({ [A]: 100 }), [failed], null)).toEqual({
      kind: "failed",
      cells: [A],
      error: "too_big",
    });
  });

  it("counts the one map file of an old installation as open", () => {
    const { west, east, north, south } = cellBounds(A);
    const most = rectOf({
      west,
      north,
      south,
      east: west + (east - west) * 0.6,
    });
    expect(sayAbout(looking({ [A]: 100 }), [], most)).toBeNull();
    const some = rectOf({
      west,
      north,
      south,
      east: west + (east - west) * 0.4,
    });
    expect(sayAbout(looking({ [A]: 100 }), [], some)?.cells).toEqual([A]);
  });
});

describe("sightOf", () => {
  /** A map that is flat paper: a pixel is a hundredth of a degree. */
  const map = (pitch: number) =>
    ({
      getContainer: () => ({ clientWidth: 400, clientHeight: 800 }),
      getVerticalFieldOfView: () => 36.87,
      getPitch: () => pitch,
      getZoom: () => 12,
      getCenter: () => spot(200, 400),
      unproject: ([x, y]: [number, number]) => spot(x, y),
    }) as unknown as MapLibreMap;
  const spot = (x: number, y: number) => ({
    lng: x / 100 + 360,
    lat: -y / 100,
    wrap: () => ({ lng: x / 100, lat: -y / 100 }),
  });

  it("looks at the part that no panel covers", () => {
    const { spots, middle, zoom } = sightOf(map(0), { left: 100, bottom: 200 });
    expect(zoom).toBe(12);
    expect(middle).toEqual({ longitude: 2, latitude: -4 });
    const xs = spots.map(({ longitude }) => longitude);
    const ys = spots.map(({ latitude }) => -latitude);
    expect([Math.min(...xs) > 1, Math.max(...xs) < 4]).toEqual([true, true]);
    expect([Math.min(...ys) > 0, Math.max(...ys) < 6]).toEqual([true, true]);
  });

  it("leaves out the haze and the sky above it", () => {
    const flat = sightOf(map(0), { left: 0, bottom: 0 }).spots;
    const tilted = sightOf(map(60), { left: 0, bottom: 0 }).spots;
    const steep = sightOf(map(75), { left: 0, bottom: 0 }).spots;
    expect(tilted).toHaveLength(flat.length);
    expect(steep.length).toBeLessThan(flat.length);
    // Half of the screen is below the middle, and always ground.
    expect(steep.length).toBeGreaterThan(flat.length / 2);
  });
});
