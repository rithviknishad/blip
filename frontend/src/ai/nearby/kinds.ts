/** What the kinds of the map mean to the app. The AI names them, and any may come. */
import { isLatin } from "@/components/Voice/heard";
import type { MissionKind } from "@/types/mission/mission";
import type { PlaceCategory } from "@/types/place/place";

/** As in `category_of` of the backend, for the kinds that people look for. */
const KINDS: Partial<Record<PlaceCategory, string>> = {
  food: "restaurant fast_food cafe food_court bar pub ice_cream juice_bar bakery",
  health: "pharmacy hospital clinic doctors dentist chemist",
  transport:
    "fuel charging_station parking bus_station bus_stop station taxi ferry_terminal aerodrome",
  outdoors: "park garden viewpoint playground beach pitch",
  culture:
    "place_of_worship museum gallery cinema theatre library arts_centre attraction artwork",
  shop: "supermarket convenience greengrocer marketplace hardware clothes electronics books mobile_phone department_store mall shoes stationery general",
  service:
    "atm bank toilets post_office police townhall hotel hostel guest_house motel drinking_water hairdresser laundry school college university",
};
const CATEGORIES = new Map(
  Object.entries(KINDS).flatMap(([category, kinds]) =>
    kinds.split(" ").map((kind) => [kind, category as PlaceCategory] as const),
  ),
);

export const categoryOf = (kind: string): PlaceCategory =>
  CATEGORIES.get(kind) ?? "other";

/** Going there for pleasure, or because something has to be done. */
export const missionKindOf = (category: PlaceCategory): MissionKind =>
  ["food", "outdoors", "culture"].includes(category) ? "exploration" : "chore";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "fast_food" as people write it. */
export const kindText = (kind: string) =>
  kind === "atm" ? "ATM" : capital(kind.replace(/_/g, " "));

/** What it is, with at most two of its cuisines: "Restaurant, Indian, Seafood". */
export function aboutOf(kind: string, detail: string) {
  const more = detail
    .split(";")
    .map((word) => word.trim().replace(/_/g, " "))
    .filter((word) => word && isLatin(word) && word !== kind.replace(/_/g, " "))
    .slice(0, 2);
  return [kindText(kind), ...more.map(capital)].join(", ").slice(0, 80);
}
