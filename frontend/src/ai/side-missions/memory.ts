/** What this device remembers about side missions. It goes with a sign-out. */
import { minutesBetween } from "@/ai/side-missions/freeTime";
import type { LocalDateTime } from "@/engine/types";
import { STORAGE_KEYS } from "@/lib/storage";
import type { Coordinates, PlaceSearchResult } from "@/types/place/place";
import { subscribeSession } from "@/Utils/request/session";
import { atom, getDefaultStore } from "jotai";
import { atomWithStorage, RESET } from "jotai/utils";

/** An offer. It becomes a mission only when I accept it. */
export interface Offer {
  /** Starts with a verb, and becomes the title of the mission. */
  title: string;
  reason: string;
  /** Null for a place of the map. It is saved together with the mission. */
  place_id: string | null;
  found: PlaceSearchResult;
  /** It goes by itself when the time is over, or when the place closes. */
  until: LocalDateTime;
}
export const offerId = ({ found }: Offer) => found.osm_id;

/** A place that I don't want to be offered for a while. */
export interface Hidden extends Coordinates {
  name: string;
  until: LocalDateTime;
}

interface Memory {
  offers: Offer[];
  hidden: Hidden[];
  /** The last offer, whoever began. */
  offered_at: LocalDateTime | null;
  /** When Blip offered something by itself, on the last day that it did. */
  noticed: LocalDateTime[];
}
const NOTHING: Memory = {
  offers: [],
  hidden: [],
  offered_at: null,
  noticed: [],
};

export const memoryAtom = atomWithStorage<Memory>(
  STORAGE_KEYS.sideMissions,
  NOTHING,
  undefined,
  { getOnInit: true },
);

/** "Offer side missions". Off means that Blip only answers when I ask. */
export const noticingAtom = atomWithStorage(
  STORAGE_KEYS.noticing,
  true,
  undefined,
  { getOnInit: true },
);

/** The offer whose card is open. */
export const openOfferAtom = atom<string | null>(null);

/** Spots that the map should show together. `SideMissions` clears it. */
export const frameAtom = atom<readonly Coordinates[] | null>(null);

const QUIET_MINUTES = 180;
const MOST_A_DAY = 3;

/** May Blip offer something that nobody asked for? */
export function mayNotice(
  { offered_at, noticed }: Memory,
  now: LocalDateTime,
): boolean {
  const today = noticed.filter((at) => at.slice(0, 10) === now.slice(0, 10));
  if (today.length >= MOST_A_DAY) return false;
  // A clock that was put back must not silence Blip for longer.
  const ago = offered_at === null ? Infinity : minutesBetween(offered_at, now);
  return ago < 0 || ago >= QUIET_MINUTES;
}

const store = getDefaultStore();
export const remember = (change: (memory: Memory) => Partial<Memory>) =>
  store.set(memoryAtom, (memory) => ({ ...memory, ...change(memory) }));

subscribeSession(() => {
  store.set(memoryAtom, RESET);
  store.set(openOfferAtom, null);
  store.set(frameAtom, null);
});
