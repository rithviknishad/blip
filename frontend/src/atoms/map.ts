import { STORAGE_KEYS } from "@/lib/storage";
import type { Coordinates } from "@/types/place/place";
import { atom } from "jotai";
import { atomWithStorage } from "jotai/utils";

export const MAP_THEMES = ["day", "sunset", "night"] as const;
export type MapTheme = (typeof MAP_THEMES)[number];

/** `auto` follows the time of day. Any other value stays until changed. */
export const mapThemeSettingAtom = atomWithStorage<MapTheme | "auto">(
  STORAGE_KEYS.mapTheme,
  "auto",
  undefined,
  { getOnInit: true },
);

/** Where the map was looking when it last came to rest. */
export const mapCentreAtom = atom<Coordinates | null>(null);

/** Parts of the screen that a panel covers, in pixels from each edge. */
export interface MapInsets {
  left: number;
  bottom: number;
}
export const mapInsetsAtom = atom<MapInsets>({ left: 0, bottom: 0 });

/** True while the user moves the map under a fixed pin. Panels step aside. */
export const pickingAtom = atom(false);

/** A position that is chosen in a form and not saved yet. */
export const draftPositionAtom = atom<Coordinates | null>(null);
