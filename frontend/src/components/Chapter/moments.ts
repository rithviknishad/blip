/**
 * When a chapter has its moment: a title when it begins, a summary when it is over.
 * Each is shown once on a device, and nothing about it is on the server.
 */
import { STORAGE_KEYS } from "@/lib/storage";
import { subscribeSession } from "@/Utils/request/session";
import type { World, WorldChapter } from "@/world/types";
import { atom, getDefaultStore } from "jotai";
import { atomWithStorage, RESET } from "jotai/utils";

/** IDs of the chapters whose title and whose summary this device has shown. */
export interface Told {
  opened: string[];
  finished: string[];
}

export const toldAtom = atomWithStorage<Told>(
  STORAGE_KEYS.chapters,
  { opened: [], finished: [] },
  undefined,
  { getOnInit: true },
);

/** The map has gone to a chapter in this visit, so it doesn't fly to me any more. */
export const mapIsTakenAtom = atom(false);

const store = getDefaultStore();
subscribeSession(() => {
  store.set(toldAtom, RESET);
  store.set(mapIsTakenAtom, false);
});

export interface Moment {
  type: "opening" | "ending";
  chapter: WorldChapter;
}

/**
 * What to show next. An ending comes before the opening of what follows. One whose
 * beginning was never seen here, such as an old one on a new phone, ends without a word.
 */
export function nextMoment(
  { chapters, focus }: Pick<World, "chapters" | "focus">,
  { opened, finished }: Told,
): Moment | null {
  const ending = chapters.find(
    ({ id, derived }) =>
      derived.status === "finished" &&
      opened.includes(id) &&
      !finished.includes(id),
  );
  if (ending) return { type: "ending", chapter: ending };
  if (focus && !opened.includes(focus.id))
    return { type: "opening", chapter: focus };
  return null;
}

/** One that was opened again has another ending to come. */
export function reopened(
  chapters: readonly WorldChapter[],
  { finished }: Told,
): string[] {
  return finished.filter((id) =>
    chapters.some(
      (chapter) => chapter.id === id && chapter.derived.status !== "finished",
    ),
  );
}

/** "Chapter 3": the third one to begin. */
export function chapterNumber(
  chapters: readonly WorldChapter[],
  { id }: Pick<WorldChapter, "id">,
): number {
  const inOrder = chapters.toSorted(
    (a, b) =>
      a.starts_on.localeCompare(b.starts_on) ||
      a.created_date.localeCompare(b.created_date) ||
      a.id.localeCompare(b.id),
  );
  return inOrder.findIndex((chapter) => chapter.id === id) + 1;
}
