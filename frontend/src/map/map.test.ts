import { applyTiles, keepOwnLayers } from "@/map/style";
import { themeForTime } from "@/map/theme";
import day from "@design/map-day.json";
import night from "@design/map-night.json";
import sunset from "@design/map-sunset.json";
import type { StyleSpecification } from "maplibre-gl";
import { describe, expect, it } from "vitest";

describe("themeForTime", () => {
  it.each([
    ["00:00", "night"],
    ["05:29", "night"],
    ["05:30", "sunset"],
    ["06:44", "sunset"],
    ["06:45", "day"],
    ["17:14", "day"],
    ["17:15", "sunset"],
    ["18:59", "sunset"],
    ["19:00", "night"],
  ])("at %s is %s", (time, theme) => {
    expect(themeForTime(new Date(`2027-01-01T${time}:00Z`), "UTC")).toBe(theme);
  });

  it("follows the user's timezone, not the device's", () => {
    const noon = new Date("2027-01-01T12:00:00Z");
    expect(themeForTime(noon, "Asia/Tokyo")).toBe("night");
    expect(themeForTime(noon, "America/New_York")).toBe("day");
  });
});

describe("applyTiles", () => {
  const styles = Object.entries({ day, sunset, night }) as unknown as [
    string,
    StyleSpecification,
  ][];

  it.each(styles)("puts the tile file into the %s style", (_name, style) => {
    const { sources } = applyTiles(style, "/tiles/town.pmtiles");
    expect(JSON.stringify(sources)).toContain(
      `pmtiles://${window.location.origin}/tiles/town.pmtiles`,
    );
    expect(JSON.stringify(sources)).not.toContain("{TILES_URL}");
    expect(JSON.stringify(sources)).toContain("OpenStreetMap");
  });

  it.each(styles)(
    "keeps only the land of the %s style without tiles",
    (_name, style) => {
      const { layers, sources } = applyTiles(style, null);
      expect(sources).toEqual({});
      expect(layers.map(({ type }) => type)).toEqual(["background"]);
    },
  );
});

describe("keepOwnLayers", () => {
  const next = {
    version: 8,
    sources: { base: { type: "vector" } },
    layers: [{ id: "land", type: "background" }],
  } as StyleSpecification;
  const line = { type: "geojson", data: "x" } as const;
  const previous = {
    ...next,
    sources: { old: { type: "vector" }, "blip-line": line },
    layers: [
      { id: "old", type: "background" },
      { id: "blip-line", type: "line", source: "blip-line" },
    ],
  } as StyleSpecification;

  it("takes only what the app added, and puts it on top", () => {
    const { sources, layers } = keepOwnLayers(previous, next);
    expect(sources).toEqual({ ...next.sources, "blip-line": line });
    expect(layers.map(({ id }) => id)).toEqual(["land", "blip-line"]);
  });

  it("changes nothing for the first style", () => {
    expect(keepOwnLayers(undefined, next)).toBe(next);
  });
});
