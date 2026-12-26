/** Which places are worth watching now: those of missions I could be done with. */
import type { DerivedStatus, LocalDateTime } from "@/engine/types";
import type { Target } from "@/location/arrival";
import type { EventRead } from "@/types/event/event";
import type { World } from "@/world/types";

const SOON_MS = 30 * 60_000;

/** Both are on the same clock, so the zone does not matter. */
const msUntil = (at: LocalDateTime, now: LocalDateTime) =>
  Date.parse(`${at}Z`) - Date.parse(`${now}Z`);

function isDue({ status, starts_at }: DerivedStatus, now: LocalDateTime) {
  if (status === "upcoming")
    return starts_at !== null && msUntil(starts_at, now) <= SOON_MS;
  return status === "active" || status === "available" || status === "overdue";
}

export function targetsOf(
  { missions, local_now }: Pick<World, "missions" | "local_now">,
  events: readonly Pick<EventRead, "verb" | "mission" | "occurrence_date">[],
): Target[] {
  const arrivals = events.filter(({ verb }) => verb === "arrived");
  return missions.flatMap(({ id, derived, place_read: place }) => {
    const { occurrence_date } = derived;
    if (!place || !occurrence_date || !isDue(derived, local_now)) return [];
    return {
      id,
      occurrence_date,
      latitude: place.latitude,
      longitude: place.longitude,
      arrival_radius_m: place.arrival_radius_m,
      recorded: arrivals.some(
        (event) =>
          event.mission === id && event.occurrence_date === occurrence_date,
      ),
    };
  });
}
