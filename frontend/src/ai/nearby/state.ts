/** What a search around me has found, while I look at it. Nothing of it is stored. */
import { frameAtom, openOfferAtom } from "@/ai/side-missions/memory";
import type { LocalDateTime } from "@/engine/types";
import type { Coordinates, PlaceSearchResult } from "@/types/place/place";
import { subscribeSession } from "@/Utils/request/session";
import { atom, getDefaultStore } from "jotai";

/** A place that was found. Its number is on its pin and on its answer. */
export interface Found extends PlaceSearchResult {
  /** One of my own places, or null for one of the map. */
  place_id: string | null;
  /** The value of OpenStreetMap, such as `fast_food`. */
  kind: string;
  /** What it is, in words: "Restaurant, Indian". */
  about: string;
  /** The map has no name for it, so `name` is what it is. */
  unnamed: boolean;
  /** Others of the kind right next to it, which have no pin of their own. */
  beside: string[];
  /** Only my own places have hours. Null when nobody knows them. */
  closes: LocalDateTime | null;
}

export const foundAtom = atom<readonly Found[]>([]);
/** The one whose card is open. */
export const openFoundAtom = atom<string | null>(null);

const store = getDefaultStore();

/** Puts them on the map, in the place of what stood there, and shows all of them. */
export function showFound(
  places: readonly Found[],
  position: Coordinates | null,
) {
  store.set(openOfferAtom, null);
  store.set(openFoundAtom, null);
  store.set(foundAtom, places);
  store.set(frameAtom, position ? [position, ...places] : places);
}

/** Opens its card. The others stay, to compare. */
export function openFound(place: Found) {
  const { osm_id } = place;
  // An answer can be tapped when the pins have gone.
  if (!store.get(foundAtom).some((other) => other.osm_id === osm_id))
    store.set(foundAtom, [place]);
  store.set(openFoundAtom, osm_id);
}

export function clearFound() {
  if (store.get(foundAtom).length === 0) return;
  store.set(foundAtom, []);
  store.set(openFoundAtom, null);
}

subscribeSession(clearFound);
