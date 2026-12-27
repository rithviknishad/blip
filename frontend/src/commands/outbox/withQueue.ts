import { createOutbox } from "@/commands/outbox/outbox";
import { createStore, type QueueStore } from "@/commands/outbox/store";
import type { DispatchDeps } from "@/commands/types";

/**
 * Puts the queue in front of the way out: what cannot leave yet waits on the
 * device. For the app only. The MCP server has no device, and an agent needs a
 * real answer, so it gives `createDispatcher` a way out without a queue.
 */
export const withQueue = (
  deps: DispatchDeps,
  store: QueueStore = createStore(),
): DispatchDeps => ({
  ...deps,
  outbox: createOutbox({
    way: deps.outbox,
    queryClient: deps.queryClient,
    store,
  }),
});
