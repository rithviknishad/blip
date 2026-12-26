/** Map files that are kept whole. An update of the app never deletes them. */
export const FILE_CACHE = "blip-map-files-v1";

/** Null where a browser has no such storage, as on a plain http address. */
const openCache = () =>
  "caches" in globalThis ? caches.open(FILE_CACHE).catch(() => null) : null;

/** A file of the map from this device, or null when it is not kept whole. */
export async function keptFile(url: string): Promise<Blob | null> {
  const cache = await openCache();
  const file = await cache?.match(url).catch(() => undefined);
  return (await file?.blob()) ?? null;
}

/**
 * Fetches a file whole and keeps it, once. Without a network, or without room,
 * nothing is lost: the next start tries again.
 */
export async function keepFile(url: string) {
  const cache = await openCache();
  if (!cache) return;
  try {
    if (await cache.match(url)) return;
    // Not into the browser's own cache as well.
    const answer = await fetch(url, { cache: "no-store", priority: "low" });
    if (!answer.ok) return;
    // Straight to the disk, because a file can be bigger than the free memory.
    await cache.put(url, answer);
    // A server that has no such file may answer with the page of the app.
    const start = (await keptFile(url))?.slice(0, 7);
    if ((await start?.text()) !== "PMTiles") await cache.delete(url);
  } catch {
    // See above.
  }
}
