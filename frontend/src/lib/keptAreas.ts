/**
 * The areas of the map that are whole on this device, so that they work in a
 * tunnel. The files lie in the Cache API (`map/keptFile.ts`), one for each area.
 * The browser may delete them when space runs out, and this file remembers what
 * was here, so that the app can say so.
 */
import { getConfig } from "@/config";
import { TILE_CACHE } from "@/lib/caches";
import { STORAGE_KEYS } from "@/lib/storage";
import { keepFile, openFiles } from "@/map/keptFile";
import type { AreaRead, Cell } from "@/types/area/area";

/** Up to this size, an area comes to the device without a question. */
export const QUIET_BYTES = 20_000_000;

/** The absolute address of the folder that `area.file` is counted from. */
const folder = () => new URL(getConfig().tiles_base, window.location.href).href;

/** The cell in the name of a file, such as `areas/10-518-352-20261224.pmtiles`. */
export const cellOfFile = (file: string) =>
  /(\d+)-(\d+)-(\d+)-[^/]*$/.exec(file)?.slice(1).join("/") as Cell | undefined;

/* What was here ----------------------------------------------------------- */

/** For each cell: it was kept, the user was asked, or the browser deleted it. */
export type Notes = Partial<Record<Cell, "kept" | "asked" | "lost">>;

export function readNotes(): Notes {
  try {
    return JSON.parse(
      localStorage.getItem(STORAGE_KEYS.keptAreas) ?? "{}",
    ) as Notes;
  } catch {
    return {};
  }
}

/** Without a word, the note of a cell is taken away. */
export function note(cells: readonly Cell[], word?: Notes[Cell]) {
  const notes = readNotes();
  for (const cell of cells) notes[cell] = word;
  try {
    localStorage.setItem(STORAGE_KEYS.keptAreas, JSON.stringify(notes));
  } catch {
    // The storage is full. At worst, a question comes twice.
  }
}

/* The files --------------------------------------------------------------- */

/** The files of areas that are here whole. Null where nothing can be kept. */
export async function filesHere(): Promise<ReadonlySet<string> | null> {
  const files = await openFiles();
  if (!files) return null;
  const from = folder();
  return new Set(
    (await files.keys())
      .filter(({ url }) => url.startsWith(from))
      .map(({ url }) => url.slice(from.length))
      .filter(cellOfFile), // not the world
  );
}

/** Whether so many bytes fit. A browser that does not say is trusted. */
export async function hasRoom(bytes: number) {
  const { quota, usage } = (await navigator.storage?.estimate?.()) ?? {};
  // Some more, for the missions and the next version of the app.
  return quota === undefined || quota - (usage ?? 0) > bytes * 1.1;
}

/** Pieces of a file that were kept one by one, while it was looked at. */
async function dropPieces(file: string) {
  if (!("caches" in globalThis)) return;
  const pieces = await caches.open(TILE_CACHE);
  const url = folder() + file;
  for (const piece of await pieces.keys())
    if (piece.url.split("?")[0] === url) await pieces.delete(piece);
}

export type Kept = "kept" | "no_room" | "failed";

/** Fetches areas whole, one after the other. What is here already stays. */
export async function keepAreas(areas: readonly AreaRead[]): Promise<Kept> {
  const sizes = areas.reduce((sum, { bytes }) => sum + bytes, 0);
  if (!(await hasRoom(sizes))) return "no_room";
  let isFirst = !Object.values(readNotes()).includes("kept");
  for (const { file, cell } of areas) {
    if (!file || !(await keepFile(folder() + file))) return "failed";
    note([cell], "kept");
    await dropPieces(file);
    // From now on there is something to lose. The browser decides by itself.
    if (isFirst) await navigator.storage?.persist?.().catch(() => false);
    isFirst = false;
  }
  return "kept";
}

/** Deletes an area from this device, also what was kept of it piece by piece. */
export async function dropArea(file: string) {
  await (await openFiles())?.delete(folder() + file);
  await dropPieces(file);
}
