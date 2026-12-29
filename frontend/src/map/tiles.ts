/**
 * Where the map gets its tiles: one source for the world, which is always there,
 * and one for the detail of what is unlocked, on top of it. Both come through
 * our own protocol, so MapLibre never sees a file, a gap or an error of a gap.
 */
import { GRID_ZOOM, rectOf, xOf, yOf, type Rect } from "@/map/areas";
import { KeptSource } from "@/map/firstTiles";
import { contains, joined, overlaps, type Ground } from "@/map/ground";
import { cutTile, readTile, type Box, type VectorTile } from "@/map/vectorTile";
import type { Coordinates } from "@/types/place/place";
import { addProtocol } from "maplibre-gl";
import { PMTiles } from "pmtiles";

const PROTOCOL = "blip";
/** The ids that a style uses, and the address that MapLibre asks for each. */
export const WORLD_SOURCE = "blip-world";
export const DETAIL_SOURCE = "base";
export const addressOf = (source: string) => `${PROTOCOL}://${source}`;

/** Below this zoom the world has everything that there is to see. */
export const DETAIL_ZOOM = 6;
/** The last zoom of the detail. */
const LAST_ZOOM = 15;

/** Unlocked ground, and the file with its detail. */
export interface Unlocked {
  rect: Rect;
  url: string;
}

const files = new Map<string, PMTiles>();
let worldUrl = "";
let unlocked: readonly Unlocked[] = [];
let ground: Ground = joined([]);

function fileAt(url: string) {
  let file = files.get(url);
  if (!file) files.set(url, (file = new PMTiles(new KeptSource(url))));
  return file;
}

/** The absolute address of a file of the map. */
export const absolute = (url: string) =>
  new URL(url, window.location.href).href;

export function setWorld(url: string) {
  worldUrl = url;
}

/** What has detail now. When two hold the same ground, the first one is used. */
export function setUnlocked(next: readonly Unlocked[]): Ground {
  unlocked = next;
  ground = joined(next.map(({ rect }) => rect));
  return ground;
}

/** Whether the map has its detail there. */
export function isUnlocked({ latitude, longitude }: Coordinates) {
  const [x, y] = [xOf(longitude), yOf(latitude)];
  return unlocked.some(({ rect }) => contains(rect, [x, y, x, y]));
}

/** The ground of a file that is no area, from its own header. */
export async function groundOf(url: string): Promise<Unlocked> {
  const header = await fileAt(url).getHeader();
  const { minLon: west, minLat: south, maxLon: east, maxLat: north } = header;
  return { url, rect: rectOf({ west, south, east, north }) };
}

/** Opens every file anew, after one could not be read. */
export function forgetFiles() {
  files.clear();
  read.clear();
}

/** Tiles that several others are cut from. A handful is on screen at a time. */
const read = new Map<string, Promise<VectorTile | null>>();
const KEEP_READ = 8;

function readOnce(file: PMTiles, z: number, x: number, y: number) {
  const key = `${file.source.getKey()} ${z}/${x}/${y}`;
  let tile = read.get(key);
  // The one that was used last goes last.
  read.delete(key);
  tile ??= file
    .getZxy(z, x, y)
    .then((raw) => (raw ? readTile(raw.data) : null));
  read.set(key, tile);
  tile.catch(() => read.delete(key));
  for (const old of read.keys()) {
    if (read.size <= KEEP_READ) break;
    read.delete(old);
  }
  return tile;
}

/** A new one each time, because the buffer goes over to MapLibre's worker. */
const empty = () => new ArrayBuffer(0);

/** The ground of one tile. */
function tileRect(z: number, x: number, y: number): Rect {
  const size = 2 ** (GRID_ZOOM - z);
  return [x * size, y * size, (x + 1) * size, (y + 1) * size];
}

/** Parts of the ground as parts of the tile. */
function boxesIn(tile: Rect, rects: readonly Rect[]): Box[] {
  const size = tile[2] - tile[0];
  return rects
    .filter((rect) => overlaps(rect, tile))
    .map((rect) => [
      (rect[0] - tile[0]) / size,
      (rect[1] - tile[1]) / size,
      (rect[2] - tile[0]) / size,
      (rect[3] - tile[1]) / size,
    ]);
}

type Find = (
  file: PMTiles,
  at: readonly [z: number, x: number, y: number],
  only: { keep?: Box[]; nameless?: Box[] },
  signal?: AbortSignal,
) => Promise<ArrayBuffer | null>;

/** A tile of a file, cut to size. Past its last zoom, a part of the last tile. */
const find: Find = async (file, [z, x, y], only, signal) => {
  const { maxZoom } = await file.getHeader();
  const above = Math.max(0, z - maxZoom);
  if (!above && !only.keep && !only.nameless?.length)
    return (await file.getZxy(z, x, y, signal))?.data ?? null;
  const scale = 2 ** above;
  const [column, row] = [Math.floor(x / scale), Math.floor(y / scale)];
  const tile = await readOnce(file, z - above, column, row);
  if (!tile) return null;
  const [left, top] = [x / scale - column, y / scale - row];
  const piece: Box = [left, top, left + 1 / scale, top + 1 / scale];
  return cutTile(tile, { piece, ...only });
};

/**
 * A tile of the world. From zoom 6 on, the detail brings the names of what is
 * unlocked, so the world keeps quiet there and no name stands twice.
 */
export async function worldTile(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal,
) {
  const nameless =
    z < DETAIL_ZOOM ? [] : boxesIn(tileRect(z, x, y), ground.apart);
  const file = fileAt(worldUrl);
  return (await find(file, [z, x, y], { nameless }, signal)) ?? empty();
}

/**
 * A tile of the detail. Nothing where the ground is locked, and no error. When a
 * file can't be read, another one with the same ground is good enough: without a
 * network, the phone may have the old city file and not yet the new area.
 */
export async function detailTile(
  z: number,
  x: number,
  y: number,
  signal?: AbortSignal,
) {
  const tile = tileRect(z, x, y);
  const whole = ground.large.some((rect) => contains(rect, tile));
  const keep = whole ? undefined : boxesIn(tile, ground.apart);
  let problem: unknown;
  for (const { rect, url } of unlocked) {
    if (!overlaps(rect, tile)) continue;
    try {
      const found = await find(fileAt(url), [z, x, y], { keep }, signal);
      if (found) return found;
    } catch (error) {
      if (signal?.aborted) throw error;
      problem ??= error;
    }
  }
  if (problem) throw problem;
  return empty();
}

const SOURCES = {
  [WORLD_SOURCE]: { tile: worldTile, minzoom: 0 },
  [DETAIL_SOURCE]: { tile: detailTile, minzoom: DETAIL_ZOOM },
};

/** Answers for `blip://<source>` and `blip://<source>/<z>/<x>/<y>`. */
export function serveMap() {
  addProtocol(PROTOCOL, async ({ url }, { signal }) => {
    const [name = "", ...at] = url.slice(PROTOCOL.length + 3).split("/");
    const { tile, minzoom } = SOURCES[name as keyof typeof SOURCES];
    if (at.length) {
      const [z = 0, x = 0, y = 0] = at.map(Number);
      return { data: await tile(z, x, y, signal) };
    }
    // Without a world there is no map, and MapLibre should say so.
    if (name === WORLD_SOURCE) await fileAt(worldUrl).getHeader();
    const tiles = [`${addressOf(name)}/{z}/{x}/{y}`];
    return { data: { tiles, minzoom, maxzoom: LAST_ZOOM } };
  });
}
