/** For tests: one browser, whose tabs share the saved queues and one lock. */
import { EMPTY, type Queue } from "@/commands/outbox/queue";
import type { QueueStore } from "@/commands/outbox/store";

const never = new Promise<never>(() => {});

export function fakeDevice() {
  const saved = new Map<string, Queue>();
  const tabs = new Set<() => void>();
  let turn: Promise<unknown> = Promise.resolve();

  return {
    saved,
    /** `close` is what a phone does: the tab stops in the middle of a line. */
    openTab(): QueueStore & { close: () => void } {
      let closed = false;
      let close = () => {};
      const gone = new Promise<void>((resolve) => (close = resolve));
      const listeners: (() => void)[] = [];
      const tell = () => listeners.forEach((listener) => listener());
      tabs.add(tell);
      return {
        async update(account, change) {
          await Promise.resolve();
          if (closed) return never;
          const old = structuredClone(saved.get(account) ?? EMPTY);
          const changed = change(old);
          if (changed === old) return old;
          const next = structuredClone(changed);
          if (next.entries.length + next.lost.length === 0)
            saved.delete(account);
          else saved.set(account, structuredClone(next));
          for (const other of tabs) if (other !== tell) other();
          return next;
        },
        inTurn(work) {
          const mine = turn.then(() =>
            closed ? undefined : Promise.race([work(), gone]),
          );
          turn = mine.catch(() => undefined);
          return mine;
        },
        onChange: (listener) => void listeners.push(listener),
        close() {
          closed = true;
          tabs.delete(tell);
          close();
        },
      };
    },
  };
}

/** A device whose storage is off or full. */
export const brokenStore: QueueStore = {
  update: () => Promise.reject(new Error("No database")),
  inTurn: (work) => work(),
  onChange: () => {},
};
