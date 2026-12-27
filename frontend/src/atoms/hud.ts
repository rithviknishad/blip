/**
 * What the parts of the HUD tell each other. They are built apart, so this is
 * the only way they talk, besides the address of the page.
 */
import { mapInsetsAtom } from "@/atoms/map";
import type { MissionKind } from "@/types/mission/mission";
import { atom } from "jotai";

/** Kinds that the legend hides, on the map and in lists. */
export const hiddenKindsAtom = atom<readonly MissionKind[]>([]);

/** Title for the mission-complete banner. `CompleteBanner` clears it. */
export const completedTitleAtom = atom<string | null>(null);

/** Mission IDs that the map should fly to. `MissionMarkers` clears it. */
export const showOnMapAtom = atom<readonly string[] | null>(null);

/** The mission that Blip's brief chose, once it has passed every check. */
export const briefNextAtom = atom<string | null>(null);

/** Text to put into the command bar, such as an example. The bar clears it. */
export const barTextAtom = atom<string | null>(null);

/** True while the map is flat. Starts as the setting says. */
export const flatMapAtom = atom(false);

/**
 * How far the HUD comes into the screen from the top and from the bottom, and how
 * high the notice is that stands on it, or 0. Pixels. `useReach` measures it.
 */
export const reachAtom = atom({ top: 0, bottom: 0, notice: 0 });

/** Between two parts that stand on each other. */
export const GAP = 10;

/** The top of everything at the bottom: the bar or a low sheet, with its notice. */
export const floorAtom = atom((get) => {
  const { bottom, notice } = get(reachAtom);
  const under = Math.max(bottom, get(mapInsetsAtom).bottom);
  return notice ? under + GAP + notice : under;
});

/** Where the card of a mission stands on a phone: on top of the command bar. */
export const cardSlotAtom = atom<HTMLElement | null>(null);
