/**
 * Keeps byte ranges of a tile file. The Cache API refuses partial answers, so
 * each one is stored as a whole answer under an address that names its range.
 */
const RANGE_PARAM = "blip-range";
/** About 200 MB, since a range is a tile or a small directory of tiles. */
const MAX_RANGES = 5000;
const CLEAN_UP_EVERY = 100;

let writes = 0;

function keyFor(request: Request) {
  const url = new URL(request.url);
  url.searchParams.set(RANGE_PARAM, request.headers.get("range") ?? "");
  return url.href;
}

async function dropFile(cache: Cache, fileUrl: string) {
  const keys = await cache.keys();
  await Promise.all(
    keys
      .filter(({ url }) => {
        const file = new URL(url);
        file.searchParams.delete(RANGE_PARAM);
        return file.href === fileUrl;
      })
      .map((key) => cache.delete(key)),
  );
}

/** The oldest ranges go first. */
async function dropOldest(cache: Cache) {
  const keys = await cache.keys();
  await Promise.all(
    keys
      .slice(0, Math.max(0, keys.length - MAX_RANGES))
      .map((key) => cache.delete(key)),
  );
}

export async function serveTiles(
  cache: Cache,
  request: Request,
  load: typeof fetch = fetch,
): Promise<Response> {
  const key = keyFor(request);
  // "no-store" is not that: pmtiles says it with every request of Chrome on
  // Windows, whose own cache mixes ranges up. This one does not.
  if (request.cache === "reload") {
    // pmtiles does this when the file behind the address has changed.
    await dropFile(cache, request.url);
  } else {
    const saved = await cache.match(key);
    if (saved)
      return new Response(saved.body, { status: 206, headers: saved.headers });
  }

  const response = await load(request);
  if (response.status !== 206) return response;
  const copy = response.clone();
  try {
    await cache.put(
      key,
      new Response(copy.body, { status: 200, headers: copy.headers }),
    );
    if (++writes % CLEAN_UP_EVERY === 0) await dropOldest(cache);
  } catch {
    // The disk is full. The map still works while there is a network.
  }
  return response;
}
