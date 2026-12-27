import { firstName, keepOwnLayers, onTheWorld } from "@/map/style";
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

describe("onTheWorld", () => {
  const styles = Object.entries({ day, sunset, night }) as unknown as [
    string,
    StyleSpecification,
  ][];

  it.each(styles)("lays the world under the %s style", (_name, style) => {
    const { sources, layers } = onTheWorld(style);
    expect(sources).toEqual({
      "blip-world": { type: "vector", url: "blip://blip-world" },
      base: {
        type: "vector",
        url: "blip://base",
        attribution: expect.stringContaining("OpenStreetMap"),
      },
    });
    const ids = layers.map(({ id }) => id);
    expect(ids.slice(0, 7)).toEqual([
      "land",
      "blip-world-earth",
      "blip-world-landuse-park",
      "blip-world-water",
      "blip-world-shore",
      "blip-world-major-road",
      "blip-world-highway-road",
    ]);
    // Everything of the style is still there, in its order, and names go last.
    expect(ids.slice(7, -1)).toEqual(
      style.layers.map(({ id }) => id).filter((id) => id !== "land"),
    );
    expect(ids.at(-1)).toBe("blip-world-city-label");
  });

  it("dims everything but the names", () => {
    const { layers } = onTheWorld(day as unknown as StyleSpecification);
    const at = layers.findIndex(({ id }) => id === firstName(layers));
    const isName = layers.map(({ type }) => type === "symbol");
    expect(isName.slice(0, at)).not.toContain(true);
    expect(isName.slice(at)).not.toContain(false);
  });

  it("draws the world at every zoom", () => {
    const { layers } = onTheWorld(day as unknown as StyleSpecification);
    for (const layer of layers.filter(({ id }) => id.startsWith("blip-")))
      expect(layer).not.toMatchObject({
        minzoom: expect.anything(),
        maxzoom: expect.anything(),
      });
  });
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

  it("keeps it under the names of the new style", () => {
    const named = {
      ...next,
      layers: [
        ...next.layers,
        { id: "names", type: "symbol", source: "base" },
        { id: "more-names", type: "symbol", source: "base" },
      ],
    } as StyleSpecification;
    const { layers } = keepOwnLayers(previous, named);
    expect(layers.map(({ id }) => id)).toEqual([
      "land",
      "blip-line",
      "names",
      "more-names",
    ]);
  });

  it("takes the world from the new style, with its new colours", () => {
    const world = (colour: string) =>
      ({
        ...next,
        sources: { "blip-world": { type: "vector", url: "blip://blip-world" } },
        layers: [
          {
            id: "blip-world-earth",
            type: "fill",
            source: "blip-world",
            paint: { "fill-color": colour },
          },
        ],
      }) as StyleSpecification;
    expect(keepOwnLayers(world("red"), world("blue"))).toEqual(world("blue"));
  });

  it("changes nothing for the first style", () => {
    expect(keepOwnLayers(undefined, next)).toBe(next);
  });
});
