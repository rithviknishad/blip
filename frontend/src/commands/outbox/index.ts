import type { Outbox, OutgoingWrite } from "@/commands/outbox/types";
import mutate from "@/Utils/request/mutate";
import { Type, type ApiRoute } from "@/Utils/request/types";

export { createOutbox } from "@/commands/outbox/outbox";
export { createStore, type QueueStore } from "@/commands/outbox/store";
export type * from "@/commands/outbox/types";

/** The way out: sends each write at once and keeps nothing. */
export const passThroughOutbox: Outbox = {
  send<TResponse>(write: OutgoingWrite) {
    const route: ApiRoute<TResponse> = {
      path: write.path,
      method: write.method,
      TRes: Type<TResponse>(),
    };
    // A stored path is a plain string, so its placeholders have no types.
    const options = { pathParams: write.pathParams, headers: write.headers };
    return mutate(
      route,
      options as { headers: Record<string, string> },
    )(write.body) as Promise<TResponse>;
  },
  pending: () => [],
  subscribe: () => () => {},
};
