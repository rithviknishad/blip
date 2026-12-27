import type { MapTheme } from "@/atoms/map";
import type { Colour } from "@/map/locked/look";
import type { StyleSpecification } from "maplibre-gl";

/** How known ground looks. */
export interface Glow {
  colour: Colour;
  /** How much of the land it covers, from 0 to 1. */
  land: number;
  /**
   * How much light it adds to water, from 0 to 1. A warm colour painted over
   * blue is only grey, so there it shines instead.
   */
  water: number;
}

function colour(hex: unknown): Colour {
  const parts = /^#(..)(..)(..)$/.exec(String(hex))?.slice(1);
  if (!parts) throw new Error(`${String(hex)} is not a colour in six digits`);
  const [red = 0, green = 0, blue = 0] = parts.map((c) => parseInt(c, 16));
  return [red / 255, green / 255, blue / 255];
}

/**
 * The look's own warm colour: the glow of its big roads by day, its horizon at
 * sunset. The night has none. There it is the glow of the roads with its blue
 * turned to red.
 */
export function glowOf(style: StyleSpecification): Glow {
  const theme = (style.metadata as Record<string, MapTheme>)["blip:theme"]!;
  const roads = style.layers.find(({ id }) => id === "major-glow");
  const road = colour((roads?.paint as Record<string, unknown>)["line-color"]);
  const glows: Record<MapTheme, Glow> = {
    day: { colour: road, land: 0.38, water: 0.09 },
    sunset: {
      colour: colour(style.sky?.["horizon-color"]),
      land: 0.16,
      water: 0.07,
    },
    night: { colour: [road[2], road[1], road[0]], land: 0.16, water: 0.06 },
  };
  return glows[theme];
}
