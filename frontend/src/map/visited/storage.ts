/**
 * Where I was, on this device only: IndexedDB, with one list of cell numbers for
 * each area, and the switch that stops it.
 */
import { SIDE, unpacked, type Spot, type Visited } from "@/map/visited/cells";
import type { Cell } from "@/types/area/area";

export interface Saved {
  visited: Visited;
  recording: boolean;
}

export interface VisitedStore {
  load(): Promise<Saved>;
  /** Adds cells to those that are saved, also when another tab saved some. */
  add(spots: readonly Spot[]): Promise<void>;
  setRecording(on: boolean): Promise<void>;
  /** Deletes the cells. The switch stays as it is. */
  clear(): Promise<void>;
  /** Calls back when another tab has changed something. */
  onChange(listener: () => void): void;
}

const NAME = "blip-visited";
const CELLS = "cells";
const SETTINGS = "settings";
const RECORDING = "recording";
/** A database that does not open by then counts as broken. */
const OPEN_MS = 3000;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    const late = setTimeout(() => reject(new Error("No answer")), OPEN_MS);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(CELLS);
      request.result.createObjectStore(SETTINGS);
    };
    request.onsuccess = () => {
      clearTimeout(late);
      resolve(request.result);
    };
    request.onerror = () => {
      clearTimeout(late);
      reject(request.error ?? new Error("No database"));
    };
  });
}

/**
 * One transaction. The database is opened for each: Safari ends the connections
 * of an app that was in the background, and one that is kept would then fail.
 */
async function inStep(
  mode: IDBTransactionMode,
  work: (cells: IDBObjectStore, settings: IDBObjectStore) => void,
) {
  const database = await open();
  try {
    await new Promise<void>((resolve, reject) => {
      const step = database.transaction([CELLS, SETTINGS], mode);
      step.oncomplete = () => resolve();
      step.onabort = () => reject(step.error ?? new Error("Not saved"));
      work(step.objectStore(CELLS), step.objectStore(SETTINGS));
    });
  } finally {
    database.close();
  }
}

/** The numbers of both, in order. A sorted list is what the disk packs best. */
function together(saved: Uint16Array | undefined, more: readonly number[]) {
  return Uint16Array.from(new Set([...(saved ?? []), ...more])).sort();
}

export function createStore(): VisitedStore {
  const tabs =
    typeof indexedDB === "undefined" ? null : new BroadcastChannel(NAME);
  /** Says only that there is something to read again. */
  const tell = () => tabs?.postMessage(null);

  return {
    async load() {
      const visited = new Map<Cell, Uint8Array>();
      let recording = true;
      await inStep("readonly", (cells, settings) => {
        const names = cells.getAllKeys() as IDBRequest<Cell[]>;
        const lists = cells.getAll() as IDBRequest<Uint16Array[]>;
        lists.onsuccess = () =>
          names.result.forEach((area, i) =>
            visited.set(area, unpacked(lists.result[i]!)),
          );
        const on = settings.get(RECORDING) as IDBRequest<boolean | undefined>;
        on.onsuccess = () => (recording = on.result ?? true);
      });
      return { visited, recording };
    },

    async add(spots) {
      const areas = new Map<Cell, number[]>();
      for (const [area, cell] of spots)
        areas.set(area, [...(areas.get(area) ?? []), cell]);
      await inStep("readwrite", (cells) => {
        for (const [area, more] of areas) {
          const saved = cells.get(area) as IDBRequest<Uint16Array | undefined>;
          saved.onsuccess = () => cells.put(together(saved.result, more), area);
        }
      });
      tell();
    },

    async setRecording(on) {
      await inStep("readwrite", (_cells, settings) =>
        settings.put(on, RECORDING),
      );
      tell();
    },

    async clear() {
      await inStep("readwrite", (cells) => cells.clear());
      tell();
    },

    onChange(listener) {
      tabs?.addEventListener("message", listener);
    },
  };
}

/** The most one area can take on the disk, in bytes. */
export const MOST_PER_AREA = SIDE * SIDE * Uint16Array.BYTES_PER_ELEMENT;
