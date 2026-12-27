/** Everything about the person's day at one moment, for one call of one agent. */
import type { Api } from "./api.ts";
import { clientFor } from "./query.ts";
import type { EventRead } from "@/types/event/event";
import type { UserRead } from "@/types/user/user";
import { queries } from "@/Utils/request/queries";
import { joinWorld } from "@/world/joinWorld";
import type { World } from "@/world/types";
import type { QueryClient } from "@tanstack/react-query";

export interface Day extends World {
  /** What can still change a status: 40 days, and all of missions that happen once. */
  events: EventRead[];
}

export class Session {
  readonly client: QueryClient;

  constructor(
    readonly api: Api,
    /** One moment for the whole call, so a change is never mixed up with time passing. */
    readonly now: Date,
    readonly me: UserRead,
  ) {
    this.client = clientFor(api);
    this.client.setQueryData(queries.me().queryKey, me);
  }

  /** Asks the API again each time. There is no position here: it never leaves the phone. */
  async day(): Promise<Day> {
    const [missions, chapters, places, events] = await Promise.all([
      this.client.fetchQuery(queries.missions()),
      this.client.fetchQuery(queries.chapters()),
      this.client.fetchQuery(queries.places()),
      this.client.fetchQuery(queries.events()),
    ]);
    const { now } = this;
    const { timezone } = this.me;
    return {
      ready: true,
      failed: false,
      ...joinWorld({
        missions,
        chapters,
        places,
        events,
        now,
        timezone,
        position: null,
      }),
      events,
    };
  }
}
