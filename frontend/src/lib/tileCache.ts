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

/** The saved ranges of one file. */
async function rangesOf(cache: Cache, fileUrl: string) {
  return (await cache.keys()).filter(({ url }) => {
    const file = new URL(url);
    file.searchParams.delete(RANGE_PARAM);
    return file.href === fileUrl;
  });
}

/** The file behind the address is another one now, so its old ranges go. */
async function dropIfChanged(cache: Cache, fileUrl: string, answer: Response) {
  const keys = await rangesOf(cache, fileUrl);
  const [first] = keys;
  const etag = answer.headers.get("etag");
  const saved = first && (await cache.match(first))?.headers.get("etag");
  if (etag !== null && etag === saved) return;
  await Promise.all(keys.map((key) => cache.delete(key)));
}

const partial = (saved: Response) =>
  new Response(saved.body, { status: 206, headers: saved.headers });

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
  const saved = await cache.match(key);
  // pmtiles says "reload" when the file seems to have changed. "no-store" is not
  // that: it says it with every request of Chrome on Windows, whose own cache
  // mixes ranges up. This one does not.
  const again = request.cache === "reload";
  if (saved && !again) return partial(saved);

  let response: Response;
  try {
    response = await load(request);
  } catch (error) {
    // Without a network an old map is better than none.
    if (saved) return partial(saved);
    throw error;
  }
  if (response.status !== 206) return response;
  const copy = response.clone();
  try {
    if (again) await dropIfChanged(cache, request.url, response);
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
