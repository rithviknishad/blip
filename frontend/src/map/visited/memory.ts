/**
 * What the app knows about where I was, while someone is signed in. The map, the
 * place list and the settings read `memoryAtom`; only this file changes it.
 */
import {
  NOWHERE,
  spotsNear,
  visit,
  type Spot,
  type Visited,
} from "@/map/visited/cells";
import { createStore, type VisitedStore } from "@/map/visited/storage";
import type { Coordinates } from "@/types/place/place";
import { atom, getDefaultStore } from "jotai";

export interface Memory {
  visited: Visited;
  /** The switch in the settings. */
  recording: boolean;
  /** This device keeps nothing, so nothing is recorded either. */
  broken: boolean;
}

/** Null until it is read, and after a sign-out. */
export const memoryAtom = atom<Memory | null>(null);

/** Saved at most this often, and when the page is hidden. */
export const SAVE_EVERY_MS = 30_000;

export function createMemory(store: VisitedStore) {
  const { get, set } = getDefaultStore();
  /** Cells that are not on the disk yet. */
  let waiting: Spot[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let savedAt = -Infinity;
  /** Counts every opening, so that a late answer changes nothing. */
  let opening = 0;
  let isOpen = false;

  const change = (next: Partial<Memory>) =>
    set(memoryAtom, (now) => now && { ...now, ...next });

  /** Whatever touches the disk waits for its turn. */
  let turn: Promise<unknown> = Promise.resolve();
  function inOrder<T>(work: () => Promise<T>): Promise<T> {
    const mine = turn.then(work);
    turn = mine.catch(() => undefined);
    return mine;
  }

  const read = () =>
    inOrder(async () => {
      const mine = opening;
      const saved = await store.load().catch(() => null);
      if (!isOpen || mine !== opening) return;
      set(
        memoryAtom,
        saved
          ? {
              visited: visit(saved.visited, waiting).visited,
              recording: saved.recording,
              broken: false,
            }
          : { visited: NOWHERE, recording: false, broken: true },
      );
    });
  store.onChange(() => isOpen && void read());

  const plan = () => {
    timer ??= setTimeout(
      () => void save(),
      Math.max(0, savedAt + SAVE_EVERY_MS - Date.now()),
    );
  };
  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    return inOrder(async () => {
      if (waiting.length === 0) return;
      const spots = waiting;
      waiting = [];
      savedAt = Date.now();
      try {
        await store.add(spots);
      } catch {
        // Full, or cut off in the background. They are tried again.
        waiting = [...spots, ...waiting];
        if (isOpen) plan();
      }
    });
  };

  const shut = () => {
    isOpen = false;
    set(memoryAtom, null);
  };
  /** What comes in while it is deleted goes too. A failure changes nothing. */
  const forget = (then: () => void) =>
    inOrder(async () => {
      await store.clear();
      waiting = [];
      then();
    });

  return {
    /** Reads what is saved. Returns what to call at the end. */
    open() {
      isOpen = true;
      opening++;
      void read();
      return () => {
        shut();
        void save();
      };
    },
    /** Marks the ground around a position. Returns the cells that are new. */
    remember(position: Coordinates): Spot[] {
      const memory = get(memoryAtom);
      if (!memory?.recording) return [];
      const { visited, added } = visit(memory.visited, spotsNear(position));
      if (added.length === 0) return added;
      change({ visited });
      waiting.push(...added);
      plan();
      return added;
    },
    save,
    setRecording(on: boolean) {
      change({ recording: on });
      return inOrder(() => store.setRecording(on));
    },
    /** Deletes it from this device, and goes on as the switch says. */
    forget: () => forget(() => change({ visited: NOWHERE })),
    /** The same before a sign-out: nothing new is recorded any more. */
    forgetAndClose: () => forget(shut),
  };
}

export const memory = createMemory(createStore());
