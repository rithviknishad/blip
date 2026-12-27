import { MAP_THEMES } from "@/atoms/map";
import { lookOf, type Colour } from "@/map/locked/look";
import { onTheWorld } from "@/map/style";
import { glowOf } from "@/map/visited/glow";
import { UNDER } from "@/map/visited/Visited";
import day from "@design/map-day.json";
import night from "@design/map-night.json";
import sunset from "@design/map-sunset.json";
import type { LineLayerSpecification, StyleSpecification } from "maplibre-gl";
import { describe, expect, it } from "vitest";

const styles = { day, sunset, night } as unknown as Record<
  "day" | "sunset" | "night",
  StyleSpecification
>;

/** Lightness, from green to red, and from blue to yellow. */
function lab(colour: Colour) {
  const [r, g, b] = colour.map((c) =>
    c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92,
  ) as [number, number, number];
  const [x, y, z] = [
    (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505,
    0.2126 * r + 0.7152 * g + 0.0722 * b,
    (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089,
  ].map((v) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116)) as [
    number,
    number,
    number,
  ];
  return { light: 116 * y - 16, red: 500 * (x - y), yellow: 200 * (y - z) };
}
/** How different two colours look. 2 is just visible, 100 is black on white. */
function difference(a: Colour, b: Colour) {
  const [one, two] = [lab(a), lab(b)];
  return Math.hypot(
    one.light - two.light,
    one.red - two.red,
    one.yellow - two.yellow,
  );
}

const hex = (value: unknown) =>
  [1, 3, 5].map(
    (at) => parseInt(String(value).slice(at, at + 2), 16) / 255,
  ) as unknown as Colour;
const paintOf = (style: StyleSpecification, id: string, key: string) =>
  hex(
    (
      style.layers.find((layer) => layer.id === id)?.paint as Record<
        string,
        unknown
      >
    )[key],
  );

/** The land, and what it looks like where I was, as the shader mixes it. */
function grounds(theme: "day" | "sunset" | "night") {
  const style = styles[theme];
  const { colour, land: cover, water: light } = glowOf(style);
  const land = paintOf(style, "land", "background-color");
  const known = land.map((c, i) =>
    Math.min(1, c * (1 - cover) + colour[i]! * cover + colour[i]! * light),
  ) as unknown as Colour;
  return { style, land, known };
}

describe.each(MAP_THEMES)("the glow in the look %s", (theme) => {
  const { style, land, known } = grounds(theme);

  it("can be seen, and is quieter than the mist of the same look", () => {
    const { mist, density } = lookOf(theme, style);
    const locked = land.map(
      (c, i) => c + (mist[i]! - c) * density,
    ) as unknown as Colour;
    const seen = difference(land, known);
    expect(seen).toBeGreaterThan(12);
    expect(seen).toBeLessThan(difference(land, locked));
  });

  it("is warmer than the ground, and never darker by much", () => {
    const [cold, warm] = [lab(land), lab(known)];
    expect(warm.red + warm.yellow).toBeGreaterThan(cold.red + cold.yellow + 8);
    expect(warm.light).toBeGreaterThan(cold.light - 7);
  });

  it.each(["minor", "medium", "major", "highway"])(
    "leaves a %s street clear",
    (kind) => {
      // A street is told from the ground by its own colour, or by its edge.
      const id = `${kind}-road`;
      const clear = (ground: Colour) =>
        Math.max(
          difference(ground, paintOf(style, id, "line-color")),
          difference(ground, paintOf(style, `${kind}-casing`, "line-color")),
        );
      expect(clear(known)).toBeGreaterThan(0.7 * clear(land));
      // The faintest street of any look has 20 on plain ground.
      expect(clear(known)).toBeGreaterThan(20);
    },
  );

  it("leaves names clear", () => {
    for (const id of ["road-label", "district-label", "city-label"]) {
      const halo = paintOf(style, id, "text-halo-color");
      const text = paintOf(style, id, "text-color");
      // The halo keeps the ground away from the letters.
      expect(difference(text, halo)).toBeGreaterThan(50);
      expect(difference(text, known)).toBeGreaterThan(
        0.7 * difference(text, land),
      );
    }
  });

  it("lies under the water and under every street", () => {
    const { layers } = onTheWorld(style);
    const place = (id: string) => layers.findIndex((layer) => layer.id === id);
    const first = (part: string) =>
      layers.findIndex(
        (layer) =>
          (layer as LineLayerSpecification).source === "base" &&
          (layer as LineLayerSpecification)["source-layer"] === part,
      );
    expect(place(UNDER.land)).toBeGreaterThan(place("landuse-park"));
    expect(place(UNDER.land)).toBe(first("water"));
    expect(place(UNDER.water)).toBe(first("roads"));
    expect(place(UNDER.water)).toBeGreaterThan(place("water"));
  });
});
