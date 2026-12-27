/** Map files that are kept whole. An update of the app never deletes them. */
export const FILE_CACHE = "blip-map-files-v1";

/** Null where a browser has no such storage, as on a plain http address. */
export const openFiles = () =>
  "caches" in globalThis ? caches.open(FILE_CACHE).catch(() => null) : null;

/** A file of the map from this device, or null when it is not kept whole. */
export async function keptFile(url: string): Promise<Blob | null> {
  const cache = await openFiles();
  const file = await cache?.match(url).catch(() => undefined);
  return (await file?.blob()) ?? null;
}

/**
 * Whether this is a map file, from its first to its last byte. A server that has
 * no such file may answer with the page of the app, and a connection may end too
 * early. The header says where the tiles start and how long they are together.
 */
async function isWhole(file: Blob | null) {
  if (!file || file.size < 127) return false;
  const header = new DataView(await file.slice(0, 127).arrayBuffer());
  const magic = new TextDecoder().decode(new Uint8Array(header.buffer, 0, 7));
  if (magic !== "PMTiles") return false;
  const [start, length] = [56, 64].map((at) => header.getBigUint64(at, true));
  return start! + length! <= BigInt(file.size);
}

/**
 * Fetches a file whole and keeps it, once. True when it is on this device then.
 * Without a network, or without room, nothing is lost: the next start tries again.
 */
export async function keepFile(url: string): Promise<boolean> {
  const cache = await openFiles();
  if (!cache) return false;
  try {
    if (await cache.match(url)) return true;
    // Not into the browser's own cache as well.
    const answer = await fetch(url, { cache: "no-store", priority: "low" });
    if (!answer.ok) return false;
    // Straight to the disk, because a file can be bigger than the free memory.
    await cache.put(url, answer);
    if (await isWhole(await keptFile(url))) return true;
    await cache.delete(url);
  } catch {
    // See above.
  }
  return false;
}

/**
 * The part of a kept file that a request asks for with `Range`. Null when the
 * file is not on this device.
 */
export async function keptPart(request: Request): Promise<Response | null> {
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range") ?? "");
  const file = range && (await keptFile(request.url));
  if (!file) return null;
  const start = Number(range[1]);
  const end = Math.min(Number(range[2] || Infinity), file.size - 1);
  if (start > end)
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${file.size}` },
    });
  return new Response(await file.slice(start, end + 1).arrayBuffer(), {
    status: 206,
    headers: { "Content-Range": `bytes ${start}-${end}/${file.size}` },
  });
}
