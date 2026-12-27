/**
 * The queue of one account, and every step it can take. Pure: `outbox.ts` saves
 * each step in one transaction, so an app that is closed between two steps
 * finds the queue as the last one left it.
 *
 *     add ──▶ waiting ──tryFirst──▶ tried ──settle──▶ gone, and in `base`
 *                │                    ├─ no answer: stays, and is sent again
 *             takeBack                └─ drop: refused, and so are those that
 *                │                             need it. `lost` says so
 *                ▼                             until it was read
 *               gone
 *
 * - What is on screen is `base`, the server's lists, with the changes that wait
 *   done again on top (`replay`). So a change can go away at any time.
 * - A change that was tried may have arrived, even without an answer. It is
 *   never just removed: its undo waits behind it.
 * - Changes are sent in order, one at a time, so only the first can be tried.
 */
import {
  applyChange,
  batchOf,
  beforeOf,
  targetOf,
  verbOf,
  type Change,
  type Saved,
} from "@/commands/outbox/saved";
import type { OutgoingWrite } from "@/commands/outbox/types";
import type { EventVerb } from "@/types/event/event";
import type { MissionUpdate } from "@/types/mission/mission";

export interface Entry extends Change {
  /** Of the mission or the place. It may be gone when it is needed. */
  title: string;
  tried: boolean;
}

/** A change that the server refused, in the words of the notice. */
export interface Loss {
  verb: EventVerb;
  title: string;
}

export interface Queue {
  /** Oldest first. */
  entries: Entry[];
  /** What the server has, as far as this device knows. */
  base: Saved;
  /** Refused, and the user has not read it yet. */
  lost: Loss[];
}

export const EMPTY: Queue = { entries: [], base: {}, lost: [] };

/** The lists with the changes that wait. `hidden` ones are left out. */
export function replay(
  { base, entries }: Queue,
  hidden: ReadonlySet<string> = new Set(),
): Saved {
  return entries
    .filter(({ write }) => !hidden.has(write.command_id))
    .reduce((saved, entry) => applyChange(saved, entry).saved, base);
}

function titleOf(saved: Saved, write: OutgoingWrite): string {
  const id = targetOf(write);
  return (
    saved.missions?.find((mission) => mission.id === id)?.title ??
    saved.places?.find((place) => place.id === id)?.name ??
    saved.chapters?.find((chapter) => chapter.id === id)?.title ??
    ""
  );
}

/** `now` is what the lists show, for a queue that is empty. */
export function add(
  queue: Queue,
  write: OutgoingWrite,
  now: Saved,
  undoes?: Change[],
): { queue: Queue; answer: unknown } {
  const base = queue.entries.length > 0 ? queue.base : now;
  const saved = replay({ ...queue, base });
  const before = beforeOf(saved, write);
  const next = applyChange(saved, { write, before, undoes });
  const about = undoes?.[0]?.write ?? write;
  // A deleted one is only in the lists before, and a new one only after.
  const title = titleOf(saved, about) || titleOf(next.saved, about);
  const entry: Entry = { write, before, undoes, title, tried: false };
  return {
    queue: { ...queue, base, entries: [...queue.entries, entry] },
    answer: next.answer,
  };
}

/** The first one is about to leave. Saved before it does. */
export function tryFirst(queue: Queue): Queue {
  const [first, ...rest] = queue.entries;
  if (!first || first.tried) return queue;
  return { ...queue, entries: [{ ...first, tried: true }, ...rest] };
}

const has = (command_id: string) => (entry: Change) =>
  entry.write.command_id === command_id;

/** The server has done it. */
export function settle(queue: Queue, command_id: string, answer: unknown) {
  const entry = queue.entries.find(has(command_id));
  if (!entry) return queue;
  return {
    ...queue,
    base: applyChange(queue.base, entry, answer).saved,
    entries: queue.entries.filter((item) => item !== entry),
  };
}

/** Whether a write cannot be done without a row that is not there. */
function needs({ write }: Change, gone: ReadonlySet<string>) {
  if (verbOf(write) === "undone") return false; // it looks for what is there
  const { place, chapter, after = [] } = (write.body ?? {}) as MissionUpdate;
  return (
    gone.has(targetOf(write)) ||
    (!!place && gone.has(place)) ||
    (!!chapter && gone.has(chapter)) ||
    after.some((id) => gone.has(id))
  );
}

/** Splits off some changes, and those after them that need what they make. */
function split(
  { entries }: Queue,
  chosen: (entry: Entry) => boolean,
  missing: string[] = [],
) {
  const gone = new Set(missing);
  const removed: Entry[] = [];
  const kept = entries.filter((entry) => {
    if (!chosen(entry) && !needs(entry, gone)) return true;
    if (verbOf(entry.write) === "created") gone.add(targetOf(entry.write));
    removed.push(entry);
    return false;
  });
  return { removed, kept };
}

/**
 * The server has refused one. `missing` is what turned out not to exist. A
 * change whose caller still waits for the answer (`asking`) is told there, and
 * one that the user has undone is no loss.
 */
export function drop(
  queue: Queue,
  command_id: string,
  missing: string[],
  asking: ReadonlySet<string>,
): Queue {
  const { removed, kept } = split(queue, has(command_id), missing);
  const undone = queue.entries.flatMap(({ undoes = [] }) => undoes);
  const lost = removed
    .filter(({ write }) => !asking.has(write.command_id))
    .filter(({ write }) => !undone.some(has(write.command_id)))
    .map(({ write, title }) => ({ verb: verbOf(write), title }));
  return { ...queue, entries: kept, lost: [...queue.lost, ...lost] };
}

/** Removes those that never left, with what needs them. */
export function takeBack(queue: Queue, commands: ReadonlySet<string>): Queue {
  const { removed, kept } = split(
    queue,
    ({ write, tried }) => !tried && commands.has(write.command_id),
  );
  return removed.length > 0 ? { ...queue, entries: kept } : queue;
}

/**
 * What an undo takes back, newest first. `known` holds the changes of this run
 * of the app that have been sent, oldest first. Empty for an older one: then
 * only the server knows.
 */
export function changesToUndo(
  queue: Queue,
  known: readonly Change[],
  write: OutgoingWrite,
  events: Saved["events"],
): Change[] {
  const target = targetOf(write);
  const { scope } = write.body as { scope: "event" | "batch" };
  const event = events?.find(({ id }) => id === target);
  const all = [...known, ...queue.entries];
  const one = all.find(has(event?.command_id ?? target));
  if (!one) return [];
  const batch = batchOf(one.write);
  if (scope === "event" || !batch) return [one];
  return all.filter((change) => batchOf(change.write) === batch).toReversed();
}
