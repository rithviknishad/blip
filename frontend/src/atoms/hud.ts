/**
 * What the parts of the HUD tell each other. They are built apart, so this is
 * the only way they talk, besides the address of the page.
 */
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

/** Where the card of a mission stands on a phone: on top of the command bar. */
export const cardSlotAtom = atom<HTMLElement | null>(null);
