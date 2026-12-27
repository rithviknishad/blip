/**
 * What the tabs of one browser share: the saved queues, and whose turn it is to
 * send. One record in IndexedDB for each account.
 */
import { EMPTY, type Queue } from "@/commands/outbox/queue";

export interface QueueStore {
  /**
   * Reads, changes and saves the queue of an account in one transaction, so two
   * tabs never write over each other. Rejects when this device keeps nothing.
   */
  update(account: string, change: (queue: Queue) => Queue): Promise<Queue>;
  /** Runs `work` while no other tab does. */
  inTurn(work: () => Promise<void>): Promise<void>;
  /** Calls back when another tab has changed a queue. */
  onChange(listener: () => void): void;
}

const NAME = "blip-outbox";
const TABLE = "queues";
/** A database that does not open by then counts as broken. */
const OPEN_MS = 3000;

/**
 * Opened for each step. Safari ends the connections of an app that was in the
 * background, and one that is kept would then fail for good.
 */
function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    const late = setTimeout(() => reject(new Error("No answer")), OPEN_MS);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE);
    request.onsuccess = () => {
      clearTimeout(late);
      resolve(request.result);
    };
    request.onerror = () => reject(request.error ?? new Error("No database"));
  });
}

export function createStore(): QueueStore {
  const tabs =
    typeof indexedDB === "undefined" ? null : new BroadcastChannel(NAME);

  return {
    async update(account, change) {
      const database = await open();
      try {
        return await new Promise<Queue>((resolve, reject) => {
          let old = EMPTY;
          let next = EMPTY;
          // "strict": it is on the disk before anyone is told that it is saved.
          const step = database.transaction(TABLE, "readwrite", {
            durability: "strict",
          });
          const table = step.objectStore(TABLE);
          const request = table.get(account) as IDBRequest<Queue | undefined>;
          request.onsuccess = () => {
            old = request.result ?? EMPTY;
            next = change(old);
            if (next === old) return;
            // Nothing waits and nothing is left to say: leave no copy behind.
            if (next.entries.length + next.lost.length === 0)
              table.delete(account);
            else table.put(next, account);
          };
          step.oncomplete = () => {
            if (next !== old) tabs?.postMessage(null);
            resolve(next);
          };
          step.onabort = () => reject(step.error ?? new Error("Not saved"));
        });
      } finally {
        database.close();
      }
    },

    inTurn: (work) =>
      navigator.locks ? navigator.locks.request(NAME, work) : work(),

    onChange(listener) {
      tabs?.addEventListener("message", listener);
    },
  };
}
