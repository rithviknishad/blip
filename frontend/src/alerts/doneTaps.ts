/**
 * What was finished with the button of a notification. The service worker has no
 * session and must not write by itself (rule 5), so it leaves a note, and the app
 * finishes the mission through the commands. A note is taken once.
 */
export interface DoneTap {
  mission_id: string;
  occurrence_date: string;
}

const NAME = "blip-alerts";
const TABLE = "done";

async function inTable<Result>(
  work: (table: IDBObjectStore) => IDBRequest<Result>,
): Promise<Result> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(TABLE, { autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("No database"));
  });
  try {
    return await new Promise<Result>((resolve, reject) => {
      const step = database.transaction(TABLE, "readwrite");
      const request = work(step.objectStore(TABLE));
      step.oncomplete = () => resolve(request.result);
      step.onabort = () => reject(step.error ?? new Error("Not saved"));
    });
  } finally {
    database.close();
  }
}

export const keepDoneTap = (tap: DoneTap) =>
  inTable((table) => table.add(tap)).then(() => undefined);

/** All of them, oldest first. Two tabs never get the same one. */
export const takeDoneTaps = (): Promise<DoneTap[]> =>
  inTable((table) => {
    const all = table.getAll() as IDBRequest<DoneTap[]>;
    all.onsuccess = () => table.clear();
    return all;
  });
