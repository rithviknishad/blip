import { MAP_THEMES } from "@/atoms/map";
import { lookOf, type Colour } from "@/map/locked/look";
import day from "@design/map-day.json";
import night from "@design/map-night.json";
import sunset from "@design/map-sunset.json";
import type { StyleSpecification } from "maplibre-gl";
import { describe, expect, it } from "vitest";

const styles = { day, sunset, night } as unknown as Record<
  "day" | "sunset" | "night",
  StyleSpecification
>;

/** How different two colours look. 2 is just visible, 100 is black on white. */
function difference(a: Colour, b: Colour) {
  const lab = (colour: Colour) => {
    const [r, g, bl] = colour.map((c) =>
      c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92,
    ) as [number, number, number];
    const [x, y, z] = [
      (0.4124 * r + 0.3576 * g + 0.1805 * bl) / 0.9505,
      0.2126 * r + 0.7152 * g + 0.0722 * bl,
      (0.0193 * r + 0.1192 * g + 0.9505 * bl) / 1.089,
    ].map((v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116)) as [
      number,
      number,
      number,
    ];
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  };
  const [one, two] = [lab(a), lab(b)];
  return Math.hypot(...one.map((v, i) => v - two[i]!));
}

const hex = (value: unknown) =>
  [1, 3, 5].map(
    (at) => parseInt(String(value).slice(at, at + 2), 16) / 255,
  ) as unknown as Colour;
const under = (ground: Colour, mist: Colour, density: number) =>
  ground.map((c, i) => c + (mist[i]! - c) * density) as unknown as Colour;
const paintOf = (style: StyleSpecification, id: string, key: string) =>
  (style.layers.find((layer) => layer.id === id)?.paint as never)?.[key];

describe("lookOf", () => {
  it.each(MAP_THEMES)(
    "shows clearly by its colour what is locked: %s",
    (theme) => {
      const { mist, density } = lookOf(theme, styles[theme]);
      const land = hex(paintOf(styles[theme], "land", "background-color"));
      const seen = difference(land, under(land, mist, density));
      expect(seen).toBeGreaterThan(20);
    },
  );
  it.each(MAP_THEMES)("still tells land from water far away: %s", (theme) => {
    const { mist, densityFar } = lookOf(theme, styles[theme]);
    const land = hex(paintOf(styles[theme], "land", "background-color"));
    const water = hex(paintOf(styles[theme], "water-label", "text-halo-color"));
    const seen = difference(
      under(land, mist, densityFar),
      under(water, mist, densityFar),
    );
    expect(seen).toBeGreaterThan(10);
  });
});
