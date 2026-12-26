import { addDays, dateOf } from "@/engine/time";
import type { LocalDateTime } from "@/engine/types";
import { dayText, endText, whenText } from "@/lib/format";
import type { World, WorldMission } from "@/world/types";

export type StatusTone = "plain" | "warn" | "bad";

/** The keys of `mission.json` that say a status in words. */
export type StatusKey =
  | "status_active"
  | "status_active_until"
  | "status_any_time"
  | "status_any_time_today"
  | "status_available_until"
  | "status_upcoming"
  | "status_overdue"
  | "status_missed"
  | "status_done"
  | "status_skipped"
  | "status_next"
  | "status_nothing"
  | "locked_waiting"
  | "locked_waiting_many"
  | "locked_closed";

export interface StatusLine {
  key: StatusKey;
  values: Record<string, string | number>;
  tone: StatusTone;
}

/** The day that ends at midnight: a midnight end belongs to the day before. */
function lastDayText(end: LocalDateTime, now: LocalDateTime) {
  if (!end.endsWith("T00:00")) return dayText(end, now);
  return dayText(`${addDays(dateOf(end), -1)}T00:00`, now);
}

/** Without a start time any hour of that day is fine, so it names the day. */
function nextText(
  start: LocalDateTime,
  now: LocalDateTime,
  { window_start }: WorldMission,
) {
  return start.endsWith("T00:00") && window_start === null
    ? dayText(start, now)
    : whenText(start, now);
}

/**
 * The one line that says why a mission is in its state, in words. The engine
 * decides the state; this only says it.
 */
export function statusLine(mission: WorldMission, world: World): StatusLine {
  const { derived, place_read: place } = mission;
  const now = world.local_now;
  const plain = (key: StatusKey): StatusLine => ({
    key,
    values: {},
    tone: "plain",
  });

  switch (derived.status) {
    case "active":
      if (derived.ends_at)
        return {
          key: "status_active_until",
          values: { time: endText(derived.ends_at, now) },
          tone: "plain",
        };
      return plain("status_active");

    case "available": {
      const end = derived.ends_at;
      if (!end) return plain("status_any_time");
      if (end === `${addDays(dateOf(now), 1)}T00:00`)
        return plain("status_any_time_today");
      return {
        key: "status_available_until",
        values: { time: endText(end, now) },
        tone: "plain",
      };
    }

    case "upcoming":
      return {
        key: "status_upcoming",
        values: { time: whenText(derived.starts_at ?? now, now) },
        tone: "plain",
      };

    case "overdue": {
      const end = derived.ends_at ?? `${derived.occurrence_date}T00:00`;
      return {
        key: "status_overdue",
        values: { day: lastDayText(end, now) },
        tone: "bad",
      };
    }

    case "missed":
      return {
        key: "status_missed",
        values: { time: endText(derived.ends_at ?? now, now) },
        tone: "bad",
      };

    case "done":
      return plain("status_done");

    case "skipped":
      return plain("status_skipped");

    case "dormant":
      if (derived.unlocks_at)
        return {
          key: "status_next",
          values: { time: nextText(derived.unlocks_at, now, mission) },
          tone: "plain",
        };
      return plain("status_nothing");

    case "locked": {
      if (derived.reason === "place_closed")
        return {
          key: "locked_closed",
          values: {
            place: place?.name ?? "",
            time: derived.unlocks_at ? whenText(derived.unlocks_at, now) : "",
          },
          tone: "warn",
        };
      const blockers = derived.waiting_for.flatMap((id) => {
        const found = world.missions.find((item) => item.id === id);
        return found ? [found.title] : [];
      });
      const [first = "", ...rest] = blockers;
      if (rest.length === 0)
        return {
          key: "locked_waiting",
          values: { title: first },
          tone: "warn",
        };
      return {
        key: "locked_waiting_many",
        values: { title: first, count: rest.length },
        tone: "warn",
      };
    }
  }
}
