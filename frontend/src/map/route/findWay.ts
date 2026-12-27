/**
 * Looks for a way along the streets, on this device alone: the streets come from the
 * tiles of the map, and nobody is asked. So it works without a network too, wherever
 * the map does.
 */
import { metresBetween } from "@/lib/geo";
import type { By } from "@/map/route/network";
import type { Answer, Message } from "@/map/route/searcher";
import { STREET_ZOOM, TILE, toUnits, type Spot } from "@/map/route/units";
import { detailTile } from "@/map/tiles";
import type { Coordinates } from "@/types/place/place";

/** As the crow flies. Farther than this, the network gets too large. */
const FARTHEST_M = 25_000;
/** Closer than this the goal is in sight, and a way around the block is no help. */
const NEAREST_M = 50;
/** Farther than this, few people walk. */
const ON_FOOT_M = 3000;
/** Nobody waits longer than this for a line. */
const PATIENCE_MS = 2000;
/** The tiles this far from the straight line, in tiles. A second try looks twice as far. */
const BAND = 2;
/** So many tiles are asked for at a time. The map needs its own ones meanwhile. */
const AT_ONCE = 8;

/** Longitude and latitude, as MapLibre wants it. */
export type LngLat = [longitude: number, latitude: number];

/**
 * The points of the way, from street to street. `none` when there is no way, or when
 * the start or the goal lies in a locked area. `late` when it takes too long.
 */
export type Found = LngLat[] | "none" | "late";

type Tile = readonly [x: number, y: number];

const tileOf = ([x, y]: Spot): Tile => [
  Math.floor(x / TILE),
  Math.floor(y / TILE),
];

/** The tiles whose middle lies in a band around a straight line. */
export function bandOf(start: Spot, goal: Spot, width: number): Tile[] {
  const [a, b] = [start, goal].map((spot) => spot.map((at) => at / TILE)) as [
    number[],
    number[],
  ];
  const [dx, dy] = [b[0]! - a[0]!, b[1]! - a[1]!];
  const square = dx * dx + dy * dy || 1;
  const range = (axis: number) =>
    [
      Math.floor(Math.min(a[axis]!, b[axis]!) - width),
      Math.floor(Math.max(a[axis]!, b[axis]!) + width),
    ] as const;
  const [left, right] = range(0);
  const [top, bottom] = range(1);
  const tiles: Tile[] = [];
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++) {
      const [px, py] = [x + 0.5 - a[0]!, y + 0.5 - a[1]!];
      const along = Math.min(1, Math.max(0, (px * dx + py * dy) / square));
      if (Math.hypot(px - along * dx, py - along * dy) <= width)
        tiles.push([x, y]);
    }
  return tiles;
}

const newWorker = () =>
  new Worker(new URL("./route.worker.ts", import.meta.url), { type: "module" });

/** Lets the map draw, and everything else that waits for its turn. */
const aMoment = () => new Promise<void>((resolve) => setTimeout(resolve));

export async function findWay(
  from: Coordinates,
  to: Coordinates,
  signal: AbortSignal,
  startWorker = newWorker,
): Promise<Found> {
  const metres = metresBetween(from, to);
  if (metres < NEAREST_M || metres > FARTHEST_M) return "none";
  const [start, goal] = [toUnits(from), toUnits(to)];

  /** Aborted when this search is over, for whatever reason. */
  const over = new AbortController();
  const end = () => over.abort();
  const timer = setTimeout(end, PATIENCE_MS);
  signal.addEventListener("abort", end);
  let worker: Worker | null = null;
  const tell = (message: Message) => {
    if (over.signal.aborted) return;
    worker ??= startWorker();
    worker.postMessage(message, "tile" in message ? [message.tile] : []);
  };

  const seen = new Set<string>();
  /** Hands tiles to the worker. Says how many of them have something in them. */
  const load = async (tiles: readonly Tile[]) => {
    const left = tiles.filter((tile) => !seen.has(tile.join()));
    for (const tile of left) seen.add(tile.join());
    let full = 0;
    const next = async () => {
      for (let at; (at = left.shift()) && !over.signal.aborted;) {
        const [x, y] = at;
        // Without a network a tile may be missing. The others may still do.
        const tile = await detailTile(STREET_ZOOM, x, y).catch(() => null);
        if (tile?.byteLength) {
          full++;
          tell({ x, y, tile });
        }
        await aMoment();
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, next));
    return full;
  };
  const ask = (by: By) =>
    new Promise<Answer>((resolve) => {
      tell({ from, to, by });
      if (!worker) return;
      worker.onmessage = ({ data }: MessageEvent<Answer>) => resolve(data);
      worker.onerror = () => resolve(null);
    });

  const search = async (): Promise<Found> => {
    // Tiles are empty where the ground is locked.
    const both = new Map(
      [start, goal].map(tileOf).map((tile) => [tile.join(), tile]),
    );
    if ((await load([...both.values()])) < both.size) return "none";
    let answer: Answer = null;
    const by = metres > ON_FOOT_M ? "car" : "foot";
    for (const width of [BAND, 2 * BAND]) {
      await load(bandOf(start, goal, width));
      answer = await ask(by);
      if (answer) break;
    }
    if (!answer && by === "car") answer = await ask("foot");
    if (!answer) return "none";
    const way: LngLat[] = [];
    for (let i = 0; i < answer.length; i += 2)
      way.push([answer[i]!, answer[i + 1]!]);
    return way;
  };

  try {
    return await Promise.race([
      search(),
      new Promise<"late">((resolve) =>
        over.signal.addEventListener("abort", () => resolve("late")),
      ),
    ]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", end);
    end();
    (worker as Worker | null)?.terminate();
  }
}
