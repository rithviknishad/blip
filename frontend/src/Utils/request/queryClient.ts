import { STORAGE_KEYS } from "@/lib/storage";
import { NetworkError } from "@/Utils/request/types";
import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import { dehydrate, QueryClient } from "@tanstack/react-query";
import {
  persistQueryClientRestore,
  persistQueryClientSubscribe,
  type PersistedClient,
} from "@tanstack/react-query-persist-client";

interface QueryMeta extends Record<string, unknown> {
  persist?: boolean;
}

declare module "@tanstack/react-query" {
  interface Register {
    defaultError: Error;
    queryMeta: QueryMeta;
  }
}

/** Change this when the shape of saved data changes. Old data is then dropped. */
const SAVED_DATA_VERSION = "1";
const SAVED_DATA_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Try even when the phone says it is offline: a failed request is how
        // the app learns that the API is out of reach.
        networkMode: "always",
        retry: (failures, error) =>
          error instanceof NetworkError && failures < 1,
        retryDelay: 800,
        staleTime: 15_000,
        // Nothing is dropped while the app runs, or it would leave the saved copy.
        gcTime: Infinity,
      },
      mutations: { networkMode: "always" },
    },
  });
}

export const queryClient = createQueryClient();

/**
 * An empty copy is removed instead of saved, so nothing is left after a
 * sign-out. It has to happen here, at the end of the persister's queue: a save
 * that was still waiting would otherwise bring the old copy back.
 */
const storage = {
  getItem: (key: string) => localStorage.getItem(key),
  setItem: (key: string, value: string) =>
    value ? localStorage.setItem(key, value) : localStorage.removeItem(key),
  removeItem: (key: string) => localStorage.removeItem(key),
};

const persistence = {
  queryClient,
  persister: createSyncStoragePersister({
    storage,
    key: STORAGE_KEYS.queries,
    serialize: (saved) =>
      saved.clientState.queries.length ? JSON.stringify(saved) : "",
    // Short, because a phone app is often closed right after a change.
    throttleTime: 200,
  }),
  maxAge: SAVED_DATA_MAX_AGE_MS,
  buster: SAVED_DATA_VERSION,
  dehydrateOptions: {
    shouldDehydrateQuery: (query: {
      meta?: QueryMeta;
      state: { data?: unknown };
    }) => query.meta?.persist === true && query.state.data !== undefined,
  },
};

/** Saves now. The persister waits a moment, and a closing app has no moment. */
function saveNow() {
  const { buster, dehydrateOptions } = persistence;
  const saved: PersistedClient = {
    buster,
    timestamp: Date.now(),
    clientState: dehydrate(queryClient, dehydrateOptions),
  };
  // Nothing loaded yet, or just signed out: leave the storage as it is.
  if (saved.clientState.queries.length === 0) return;
  try {
    localStorage.setItem(STORAGE_KEYS.queries, JSON.stringify(saved));
  } catch {
    // The storage is full. The copy from before stays.
  }
}

/** Loads what was saved, then keeps saving. Call it once, before rendering. */
export async function startPersistence() {
  await persistQueryClientRestore(persistence);
  // However new the saved copy is, ask the server again when the app opens.
  await queryClient.invalidateQueries({ refetchType: "none" });
  persistQueryClientSubscribe(persistence);
  // iPhone apps are often ended in the background without a `pagehide`.
  window.addEventListener("pagehide", saveNow);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") saveNow();
  });
}

/** Removes everything that belongs to the account from this device. */
export async function clearAccountData() {
  queryClient.clear();
  localStorage.removeItem(STORAGE_KEYS.queries);
}
