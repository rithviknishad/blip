export const PLACE_CATEGORIES = [
  "home",
  "work",
  "food",
  "shop",
  "service",
  "transport",
  "outdoors",
  "culture",
  "health",
  "other",
] as const;
export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

export const PLACE_SOURCES = ["pin", "current_location", "osm"] as const;
export type PlaceSource = (typeof PLACE_SOURCES)[number];

/** ISO weekday: 1 is Monday, 7 is Sunday. */
export type IsoWeekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Times are `HH:MM`. If `close` is not later than `open`, it closes the next day. */
export interface OpeningRule {
  days: IsoWeekday[];
  open: string;
  close: string;
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

interface PlaceBase extends Coordinates {
  name: string;
  aliases: string[];
  arrival_radius_m: number;
  category: PlaceCategory;
  /** Empty means always open. */
  opening_rules: OpeningRule[];
  source: PlaceSource;
  notes: string;
}

export interface PlaceRead extends PlaceBase {
  id: string;
  created_date: string;
  modified_date: string;
}

/** `id` is chosen on the device, so a place exists before the server answers. */
export type PlaceCreate = Coordinates &
  Pick<PlaceBase, "name" | "source"> &
  Partial<PlaceBase> & { id?: string };

/** Only the fields that are sent change. */
export type PlaceUpdate = Partial<PlaceBase>;

export interface PlaceSearchResult extends Coordinates {
  name: string;
  address: string;
  category: PlaceCategory;
  osm_id: string;
}
