/**
 * What this device remembers about areas that nobody asked for. Cells only, never
 * a position. It stays here, and the server never hears that Blip chose them.
 */
import { STORAGE_KEYS } from "@/lib/storage";
import type { AreaRead, Cell } from "@/types/area/area";
import { subscribeSession } from "@/Utils/request/session";
import { getDefaultStore } from "jotai";
import { atomWithStorage } from "jotai/utils";

export interface Memory {
  /** The areas that came by themselves, and when I last looked at each. Milliseconds. */
  seen: Partial<Record<Cell, number>>;
  /** The last day on which a ride asked for cells, and how many. */
  ride: { date: string; asked: number };
  /** The cell of each mission. Null until the first look, which asks for nothing. */
  missions: Record<string, Cell> | null;
}
const NOTHING: Memory = {
  seen: {},
  ride: { date: "", asked: 0 },
  missions: null,
};

export const memoryAtom = atomWithStorage<Memory>(
  STORAGE_KEYS.autoAreas,
  NOTHING,
  undefined,
  { getOnInit: true },
);

/** "Unlock the map as I travel". */
export const aheadAtom = atomWithStorage(
  STORAGE_KEYS.unlockAhead,
  true,
  undefined,
  { getOnInit: true },
);

const store = getDefaultStore();
export const recall = () => store.get(memoryAtom);
export const remember = (change: (memory: Memory) => Partial<Memory>) =>
  store.set(memoryAtom, (memory) => ({ ...memory, ...change(memory) }));

// Whose missions they are can change. The files stay on the device, so what came by
// itself is still known after that.
subscribeSession(() => remember(() => ({ missions: null })));

export const cameByItself = ({ cell }: AreaRead) =>
  recall().seen[cell] !== undefined;

/** I want these myself now, so they are no longer Blip's to put away. */
export const wanted = (cells: readonly Cell[]) =>
  remember(({ seen }) => {
    const left = { ...seen };
    for (const cell of cells) delete left[cell];
    return { seen: left };
  });

/* The limit of a day ------------------------------------------------------- */

const MOST_A_DAY = 6;

export const mayAsk = ({ ride }: Memory, today: string) =>
  ride.date !== today || ride.asked < MOST_A_DAY;

/** `today` with one more, or with one less when it never left the device. */
export const count = (today: string, by: 1 | -1) =>
  remember(({ ride }) => ({
    ride: {
      date: today,
      asked: Math.max(0, (ride.date === today ? ride.asked : 0) + by),
    },
  }));
