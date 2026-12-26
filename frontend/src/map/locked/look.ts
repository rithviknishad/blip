import type { MapTheme } from "@/atoms/map";
import type { StyleSpecification } from "maplibre-gl";

/** Red, green and blue, from 0 to 1. */
export type Colour = readonly [number, number, number];

/** How locked ground looks. */
export interface Look {
  /** What lies over the ground. */
  mist: Colour;
  /**
   * How much of the ground it hides, from 0 to 1. Seen from far away it is
   * thinner, because there the shapes of the land are all there is to see.
   */
  density: number;
  densityFar: number;
  /** The light at the edge of what is unlocked. It is added to the mist. */
  light: Colour;
  /** The survey marks on the ground. */
  marks: Colour;
  /** Far away, where a tilted map meets the sky. */
  far: Colour;
}

const dim = ([red, green, blue]: Colour, by: number): Colour => [
  red * by,
  green * by,
  blue * by,
];
const mix = (a: Colour, b: Colour, share: number): Colour => [
  a[0] + (b[0] - a[0]) * share,
  a[1] + (b[1] - a[1]) * share,
  a[2] + (b[2] - a[2]) * share,
];

function colour(hex: unknown): Colour {
  const parts = /^#(..)(..)(..)$/.exec(String(hex))?.slice(1);
  if (!parts) throw new Error(`${String(hex)} is not a colour in six digits`);
  const [red = 0, green = 0, blue = 0] = parts.map((c) => parseInt(c, 16));
  return [red / 255, green / 255, blue / 255];
}

/**
 * The colours come from the style, so the mist belongs to its hour. By day and
 * at sunset it is darker than the ground. The ground of the night is nearly
 * black, and darker does not show there, so its mist is lighter: moonlight.
 */
export function lookOf(theme: MapTheme, style: StyleSpecification): Look {
  const paint = (id: string, key: string) => {
    const layer = style.layers.find((one) => one.id === id);
    return colour((layer?.paint as Record<string, unknown>)?.[key]);
  };
  const { "sky-color": top, "horizon-color": bottom } = style.sky ?? {};
  const [sky, horizon] = [colour(top), colour(bottom)];
  const name = paint("city-label", "text-color");
  const street = paint("road-label", "text-color");
  const looks: Record<MapTheme, Look> = {
    day: {
      mist: mix(street, sky, 0.36),
      density: 0.76,
      densityFar: 0.52,
      light: dim(horizon, 0.16),
      marks: paint("city-label", "text-halo-color"),
      far: horizon,
    },
    sunset: {
      mist: mix(sky, paint("water-label", "text-color"), 0.26),
      density: 0.8,
      densityFar: 0.5,
      light: dim(horizon, 0.24),
      marks: street,
      far: horizon,
    },
    night: {
      mist: mix(
        mix(street, paint("water-label", "text-color"), 0.35),
        sky,
        0.53,
      ),
      density: 0.74,
      densityFar: 0.38,
      light: dim(paint("major-glow", "line-color"), 0.28),
      marks: name,
      far: horizon,
    },
  };
  return looks[theme];
}
