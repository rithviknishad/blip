import {
  askingMissions,
  completionsOf,
  progressOf,
  type Completion,
  type Progress,
} from "@/progress/progress";
import type { EventRead } from "@/types/event/event";
import eventApi from "@/types/event/eventApi";
import { queries } from "@/Utils/request/queries";
import query from "@/Utils/request/query";
import { useWorld } from "@/world/useWorld";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

const loadAll = query.all(eventApi.list, {
  queryParams: { verb: "completed", counted: true },
});

/** Everything that was ever finished, and not undone. Saved, for offline. */
export const historyQuery = () =>
  queryOptions({
    queryKey: ["completions"],
    // Only what counts: a year of whole events would fill the phone's storage.
    queryFn: async (context): Promise<Completion[]> =>
      (
        (await loadAll(context)) as (EventRead & Pick<Completion, "kind">)[]
      ).map(
        ({ id, command_id, mission, kind, occurrence_date, occurred_at }) => ({
          id,
          command_id,
          mission,
          kind,
          occurrence_date,
          occurred_at,
        }),
      ),
    meta: { persist: true },
    // What happens here is in `queries.events()` at once. This is the rest.
    staleTime: 10 * 60_000,
  });

/** Null until everything has loaded once. */
export function useProgress(): Progress | null {
  const { local_now, timezone } = useWorld();
  const { data: history } = useQuery(historyQuery());
  const { data: events } = useQuery(queries.events());
  const { data: missions } = useQuery(queries.missions());
  const date = local_now.slice(0, 10);
  return useMemo(
    () =>
      history && events && missions
        ? progressOf(
            completionsOf(history, events, missions),
            askingMissions(missions, events),
            { date, timezone },
          )
        : null,
    [history, events, missions, date, timezone],
  );
}
