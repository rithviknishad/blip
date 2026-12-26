/**
 * The outbox: every write is saved on the device before it leaves, and leaves
 * the device when the server has it, or has refused it.
 *
 * With a connection the caller hears the server's answer, as before. Without
 * one, or when the server takes too long, it gets the answer that the server
 * would give, and the change waits. `queue.ts` has the steps. This file saves
 * them, sends, and keeps the lists on screen up to date.
 *
 * Closed at any point, nothing is lost and nothing happens twice:
 *
 * | Closed                                  | The next start                    |
 * | --------------------------------------- | --------------------------------- |
 * | before the change is saved              | it was never said to be saved     |
 * | saved, not sent                         | it is sent                        |
 * | sent, no answer, or the answer was lost | it is sent again with the same ID |
 * | answered, that was not saved            | the same                          |
 * | refused, the notice was not read        | the notice comes again            |
 */
import { tellLost } from "@/commands/outbox/notice";
import {
  add,
  changesToUndo,
  drop,
  EMPTY,
  replay,
  settle,
  takeBack,
  tryFirst,
  type Entry,
  type Queue,
} from "@/commands/outbox/queue";
import {
  actionOf,
  applyChange,
  beforeOf,
  isMissing,
  KINDS,
  targetOf,
  touchedBy,
  type Change,
  type Kind,
  type Saved,
} from "@/commands/outbox/saved";
import type { QueueStore } from "@/commands/outbox/store";
import type { Outbox, OutgoingWrite } from "@/commands/outbox/types";
import type { UndoResponse } from "@/types/event/event";
import eventApi from "@/types/event/eventApi";
import { getConnection } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import query from "@/Utils/request/query";
import { isSignedIn, subscribeSession } from "@/Utils/request/session";
import { HTTPError, NetworkError } from "@/Utils/request/types";
import { waitingAtom } from "@/Utils/request/waiting";
import type { QueryClient } from "@tanstack/react-query";
import { getDefaultStore } from "jotai";

/** How long a caller waits for the server before the change counts as waiting. */
const PATIENCE_MS = 4000;
const FIRST_PAUSE_MS = 1000;
const LONGEST_PAUSE_MS = 60_000;

/** Answers that may be different the next time: too slow, too early, too many. */
const NOT_YET = [401, 408, 425, 429];

/**
 * The server will never do this one. Only its own words count: a page of a
 * proxy in between has no `errors`, and must not cost anyone a change.
 */
function isRefusal(error: unknown): error is HTTPError {
  return (
    error instanceof HTTPError &&
    error.status < 500 &&
    !NOT_YET.includes(error.status) &&
    error.errors.length > 0
  );
}

/** The same for an answer: the sign-in page of a train's Wi-Fi is none. */
function checked(write: OutgoingWrite, answer: unknown) {
  const real =
    write.method === "DELETE"
      ? answer === null
      : typeof answer === "object" && answer !== null;
  if (!real) throw new HTTPError(502, []);
  return answer;
}

/** Someone who waits for the answer to a write, in this tab. */
interface Caller {
  resolve: (answer: unknown) => void;
  reject: (error: unknown) => void;
  timer?: ReturnType<typeof setTimeout>;
}

export function createOutbox({
  way,
  queryClient,
  store,
}: {
  /** The way out. */
  way: Pick<Outbox, "send">;
  queryClient: QueryClient;
  store: QueueStore;
}): Outbox {
  /** Whose queue is open. */
  let account: string | null = null;
  let queue: Queue = EMPTY;
  let opened: Promise<unknown> = Promise.resolve();
  let isOpen = false;
  /** Changes of this run that have been sent, oldest first, for their undo. */
  let known: Change[] = [];
  /** Lists that came from the server, and are not saved with the queue yet. */
  let fresh: Saved = {};
  const callers = new Map<string, Caller>();
  const listeners = new Set<() => void>();

  /* What is saved ------------------------------------------------------- */

  let last: Promise<unknown> = Promise.resolve();

  /** One step of the queue, saved. Steps happen in the order of the calls. */
  function save(change: (queue: Queue) => Queue): Promise<Queue> {
    const owner = account;
    const step = last.then(async () => {
      if (!owner) throw new HTTPError(401, []);
      const lists = fresh;
      const next = await store.update(owner, (saved) =>
        change(withLists(saved, lists)),
      );
      if (owner === account) {
        // One that came while this was saved goes along with the next step.
        if (fresh === lists) fresh = {};
        queue = { ...next, base: { ...next.base, ...fresh } };
      }
      return next;
    });
    last = step.catch(() => undefined);
    return step;
  }

  /** Opens the queue of whoever is signed in, if it is not open yet. */
  function open() {
    const me = queryClient.getQueryData(queries.me().queryKey)?.id;
    if (!me || !isSignedIn() || me === account) return opened;
    account = me;
    opened = save((saved) => saved).then(
      () => {
        isOpen = true;
        if (queue.entries.length > 0) show();
        tell();
      },
      () => undefined, // this device keeps nothing
    );
    return opened;
  }

  /* What is on screen --------------------------------------------------- */

  const listOf = (kind: Kind) => queries[kind]().queryKey;

  function onScreen(): Saved {
    return Object.fromEntries(
      KINDS.map((kind) => [kind, queryClient.getQueryData(listOf(kind))]),
    );
  }

  function put(saved: Saved) {
    if (!isSignedIn()) return;
    for (const kind of KINDS) {
      if (!saved[kind]) continue;
      // As old as it was: this is not news from the server.
      const { dataUpdatedAt: updatedAt = 0 } =
        queryClient.getQueryState(listOf(kind)) ?? {};
      queryClient.setQueryData(listOf(kind), saved[kind], { updatedAt });
    }
  }

  /** Those that someone still waits for are not on screen yet. */
  const waiting = () =>
    queue.entries.filter(({ write }) => !callers.has(write.command_id));

  function show() {
    put(replay(queue, new Set(callers.keys())));
    report();
  }

  function report() {
    getDefaultStore().set(waitingAtom, { count: waiting().length, discard });
    listeners.forEach((listener) => listener());
  }

  function tell() {
    tellLost(queue.lost, () => {
      void save((saved) => ({ ...saved, lost: [] })).catch(() => undefined);
    });
  }

  /** Loads lists again. This also replaces a load that began before a change. */
  function refresh(kinds: Iterable<Kind>) {
    return Promise.all(
      [...kinds].map((kind) =>
        queryClient.invalidateQueries({ queryKey: listOf(kind) }),
      ),
    );
  }

  async function discard() {
    await save(() => EMPTY).catch(() => undefined);
    known = [];
    report();
  }

  /* Sending ------------------------------------------------------------- */

  const canSend = () =>
    account !== null && isSignedIn() && getConnection() === "online";

  /** The server's ID of the event to undo, or null when there is none. */
  async function eventToUndo({ write, undoes = [] }: Change) {
    const target = targetOf(write);
    const [oldest] = undoes.toReversed();
    if (!oldest) return target;
    // One second earlier, in case `since` leaves out the instant itself.
    const first = Date.parse(oldest.write.headers["Blip-Occurred-At"]) - 1000;
    const queryParams = { since: new Date(first).toISOString() };
    const events = await query.all(eventApi.list, { queryParams })();
    const commands = undoes.map((change) => change.write.command_id);
    const found = events.find(
      ({ id, command_id }) => id === target || commands.includes(command_id),
    );
    return found?.id ?? null;
  }

  async function deliver(change: Change): Promise<unknown> {
    const { write } = change;
    if (actionOf(write) !== "undo")
      return checked(write, await way.send(write));
    const id = await eventToUndo(change);
    // It never got there, or it was refused. Then there is nothing to undo.
    if (!id) return { events: [] } satisfies UndoResponse;
    return checked(write, await way.send({ ...write, pathParams: { id } }));
  }

  let again = false;
  let sending: Promise<void> | null = null;
  let pause = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  /** Sends what waits, now. */
  function wake() {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!canSend()) return;
    again = true;
    sending ??= (async () => {
      while (again) {
        again = false;
        await store.inTurn(sendAll).catch(later);
      }
      // Whoever still waits hears what the server would say.
      for (const [command_id, { timer }] of [...callers])
        if (timer) letGo(command_id);
      sending = null;
    })();
  }

  /** The server has trouble. Tries again after a pause that grows. */
  function later() {
    pause = Math.min(Math.max(pause * 2, FIRST_PAUSE_MS), LONGEST_PAUSE_MS);
    if (timer) clearTimeout(timer);
    timer = setTimeout(wake, pause);
  }

  /** In order, one at a time, until nothing waits or something is in the way. */
  async function sendAll() {
    const owner = account;
    /** What to load again at the end. */
    const touched = new Set<Kind>();
    while (canSend() && account === owner) {
      const [entry] = (await save(tryFirst)).entries;
      if (!entry) break;
      try {
        const answer = await deliver(entry);
        touchedBy(entry.write).forEach((kind) => touched.add(kind));
        await arrived(entry, answer);
      } catch (error) {
        if (isRefusal(error)) await refused(entry, error);
        else {
          // Without a connection, the next list that loads starts it again.
          // Without a session, the next sign-in does.
          if (!(error instanceof NetworkError) && canSend()) later();
          break;
        }
      }
    }
    void refresh(touched);
  }

  async function arrived(entry: Entry, answer: unknown) {
    const { command_id } = entry.write;
    pause = 0;
    // A list that was asked for before now may not have the change. It is
    // loaded again at the end of `sendAll`.
    const stale = touchedBy(entry.write);
    void queryClient.cancelQueries(
      {
        predicate: ({ queryKey, state }) =>
          state.data !== undefined && stale.includes(queryKey[0] as Kind),
      },
      { silent: true },
    );
    await save((saved) => settle(saved, command_id, answer));
    known.push(entry);
    const caller = forget(command_id);
    show();
    // What an older undo has put back is only in the server's lists.
    if (entry.undoes?.length === 0) await refresh(KINDS);
    caller?.resolve(answer);
  }

  async function refused(entry: Entry, error: HTTPError) {
    const { command_id } = entry.write;
    const asked = callers.has(command_id);
    const type = error.errors[0]?.type;
    // What it wanted is so already. Someone who still waits is told all the same.
    const fulfilled =
      type === "already_undone" ||
      (entry.write.method === "DELETE" && error.status === 404);
    if (fulfilled && !asked)
      return arrived(
        entry,
        actionOf(entry.write) === "undo" ? { events: [] } : null,
      );

    const missing = error.status === 404 ? [targetOf(entry.write)] : [];
    const asking = new Set(callers.keys());
    const before = queue.entries;
    await save((saved) => drop(saved, command_id, missing, asking));
    known.push(entry); // a batch can still be undone through it
    const left = new Set(queue.entries.map(({ write }) => write.command_id));
    for (const { write } of before)
      if (!left.has(write.command_id)) forget(write.command_id)?.reject(error);
    show();
    tell();
  }

  /* Callers ------------------------------------------------------------- */

  function forget(command_id: string) {
    const caller = callers.get(command_id);
    clearTimeout(caller?.timer);
    callers.delete(command_id);
    return caller;
  }

  /** The caller goes on, and the change counts as waiting from now on. */
  function letGo(command_id: string) {
    const caller = forget(command_id);
    if (!caller) return;
    show();
    caller.resolve(PREDICTED);
  }

  /** For a device that keeps nothing: sent at once, or not at all. */
  async function sendNow(change: Change) {
    const answer = await deliver(change);
    put(applyChange(onScreen(), change, answer).saved);
    known.push(change);
    void refresh(touchedBy(change.write));
    return answer;
  }

  async function send(write: OutgoingWrite): Promise<unknown> {
    // Changes are kept for one account, so that they never reach another one.
    await queryClient.ensureQueryData(queries.me());
    await open();
    const { command_id } = write;
    const undoing = actionOf(write) === "undo";
    const online = canSend();
    if (!online && isMissing(onScreen(), write)) throw new HTTPError(404, []);

    let predicted: unknown;
    let added = true;
    const step = (saved: Queue): Queue => {
      const now = onScreen();
      if (!undoing) {
        const next = add(saved, write, now);
        predicted = next.answer;
        return next.queue;
      }
      const changes = changesToUndo(saved, known, write, now.events);
      const commands = new Set(changes.map((item) => item.write.command_id));
      const rest = takeBack(saved, commands);
      const waits = new Set(rest.entries.map((item) => item.write.command_id));
      const there = changes.filter(
        (item) => waits.has(item.write.command_id) || known.includes(item),
      );
      if (changes.length > 0 && there.length === 0) {
        added = false;
        predicted = { events: [] } satisfies UndoResponse;
        return rest;
      }
      const next = add(rest, write, now, there);
      predicted = next.answer;
      return next.queue;
    };

    const answered = new Promise<unknown>((resolve, reject) => {
      callers.set(command_id, { resolve, reject });
    });
    try {
      await save(step);
    } catch (error) {
      forget(command_id);
      // It would go before those that wait, and it may need them.
      if (queue.entries.length > 0) throw new NetworkError(error);
      const now = onScreen();
      const undoes = undoing
        ? changesToUndo(EMPTY, known, write, now.events)
        : undefined;
      return sendNow({ write, before: beforeOf(now, write), undoes });
    }
    if (added && online) {
      const caller = callers.get(command_id);
      if (caller)
        caller.timer = setTimeout(() => letGo(command_id), PATIENCE_MS);
      wake();
    } else {
      letGo(command_id);
    }
    const answer = await answered;
    return answer === PREDICTED ? predicted : answer;
  }

  /* What wakes it ------------------------------------------------------- */

  queryClient.getQueryCache().subscribe((event) => {
    const [name] = event.query.queryKey;
    // The first screen that is drawn opens the queue, also without a network.
    if (event.type === "observerAdded" && name === "me") void open();
    if (
      event.type !== "updated" ||
      event.action.type !== "success" ||
      event.action.manual
    )
      return;
    // The server has answered something, so it can be reached.
    if (KINDS.includes(name as Kind))
      loaded({ [name as Kind]: event.query.state.data });
    void open().then(() => {
      if (queue.entries.length > 0 && !timer && !sending) wake();
    });
  });

  /** A list came from the server. What waits is done again on top of it. */
  function loaded(lists: Saved) {
    if (isOpen && queue.entries.length === 0) return;
    fresh = { ...fresh, ...lists };
    // Not known yet whether anything waits: `open` puts them together.
    if (queue.entries.length === 0) return;
    // At once, so that the screen never shows the list without them.
    queue = withLists(queue, lists);
    show();
    void save((saved) => saved).then(show, () => undefined);
  }

  store.onChange(() => {
    if (!account) return;
    const count = queue.entries.length;
    void save((saved) => saved).then(
      () => {
        show();
        tell();
        // Another tab has sent them.
        if (queue.entries.length < count) void refresh(KINDS);
      },
      () => undefined,
    );
  });

  subscribeSession(() => {
    if (isSignedIn()) return; // `me` loads next, and says whose queue to open
    for (const command_id of [...callers.keys()]) letGo(command_id);
    // The session has ended, not the changes: they wait for the next sign-in.
    // The copy of the lists goes, like everything else of the account.
    if (account)
      void save((saved) => ({ ...saved, base: {} })).catch(() => undefined);
    account = null;
    isOpen = false;
    queue = EMPTY;
    known = [];
    fresh = {};
    if (timer) clearTimeout(timer);
    timer = null;
    pause = 0;
    report();
  });

  return {
    send: <TResponse>(write: OutgoingWrite) =>
      send(write) as Promise<TResponse>,
    pending: () => waiting().map(({ write }) => write),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** The queue of an account whose lists have just been loaded. */
function withLists(queue: Queue, lists: Saved): Queue {
  if (queue.entries.length === 0 || Object.keys(lists).length === 0)
    return queue;
  return { ...queue, base: { ...queue.base, ...lists } };
}

/** Stands for the answer that the server would give. */
const PREDICTED = Symbol("predicted");
