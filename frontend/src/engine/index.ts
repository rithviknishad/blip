import {
  isOpenAt,
  nextDateAfter,
  nextOpening,
  occursOn,
  windowOn,
  type OccurrenceWindow,
} from "@/engine/occurrence";
import { addDays, dateOf, localDateTime } from "@/engine/time";
import type {
  DerivedStatus,
  DerivedWorld,
  DeriveStatusInput,
  DeriveWorldInput,
  EngineEvent,
  EngineMission,
  EnginePlace,
  LocalDateTime,
  PredecessorState,
} from "@/engine/types";

export {
  byFocus,
  deriveChapters,
  isInBackground,
  isSettled,
} from "@/engine/chapters";
export { listDate, shownItems, type ShownItem } from "@/engine/checklist";
export type * from "@/engine/types";

/** A started turn that is this young still counts as the one of yesterday. */
const STILL_STARTED_MS = 6 * 60 * 60 * 1000;

/** Statuses that block a mission waiting for this one. */
const BLOCKING = new Set([
  "upcoming",
  "available",
  "active",
  "locked",
  "overdue",
]);

const DECIDING = new Set(["started", "completed", "skipped"]);

/** Events that a later undo took back, and the undo events themselves, are dropped. */
function liveEvents(events: readonly EngineEvent[]): EngineEvent[] {
  const reverted = new Set<string>();
  for (const event of events) {
    if (event.verb === "undone" && event.reverts) reverted.add(event.reverts);
  }
  return events.filter(
    (event) => event.verb !== "undone" && !reverted.has(event.id),
  );
}

/** The live events of each mission, read once. */
function ledgerOf(events: readonly EngineEvent[]): Map<string, EngineEvent[]> {
  const byMission = new Map<string, EngineEvent[]>();
  for (const event of liveEvents(events)) {
    if (event.mission === null) continue;
    const list = byMission.get(event.mission);
    if (list) list.push(event);
    else byMission.set(event.mission, [event]);
  }
  return byMission;
}

/** The instant and its local reading, computed once per call. */
interface Clock {
  now: string;
  nowMs: number;
  at: LocalDateTime;
  today: string;
}

function clockOf(now: string, timezone: string): Clock {
  const at = localDateTime(now, timezone);
  return { now, nowMs: Date.parse(now), at, today: dateOf(at) };
}

/** Which of two decisions came later: by instant, then by the larger id. */
function isLater(a: EngineEvent, b: EngineEvent): boolean {
  const timeA = Date.parse(a.occurred_at);
  const timeB = Date.parse(b.occurred_at);
  if (timeA !== timeB) return timeA > timeB;
  return a.id > b.id;
}

/** The started, completed or skipped event that decides an occurrence. */
function decisionFor(
  events: readonly EngineEvent[],
  date: string,
): EngineEvent | null {
  let best: EngineEvent | null = null;
  for (const event of events) {
    if (event.occurrence_date !== date || !DECIDING.has(event.verb)) continue;
    if (best === null || isLater(event, best)) best = event;
  }
  return best;
}

/**
 * The occurrence the mission is about now, or null. A repeating mission has
 * one of: yesterday's (started and young, or crossing midnight and not ended),
 * or today's. A `once` mission always has its start date.
 */
function currentOccurrence(
  mission: EngineMission,
  events: readonly EngineEvent[],
  clock: Clock,
): string | null {
  if (mission.recurrence.type === "once") return mission.starts_on;

  const { today, at, nowMs } = clock;
  const yesterday = addDays(today, -1);
  if (occursOn(mission, yesterday)) {
    const decision = decisionFor(events, yesterday);
    const startedAt = decision ? Date.parse(decision.occurred_at) : NaN;
    const young =
      decision?.verb === "started" && nowMs - startedAt < STILL_STARTED_MS;
    const { ends_at, crosses } = windowOn(mission, yesterday);
    const running = crosses && ends_at !== null && at < ends_at;
    if (young || running) return yesterday;
  }
  if (occursOn(mission, today)) return today;
  return null;
}

/** The start of the first occurrence after today. */
function nextStart(
  mission: EngineMission,
  today: string,
): LocalDateTime | null {
  const date = nextDateAfter(mission, today);
  return date && windowOn(mission, date).starts_at;
}

/** Whether a predecessor is still in the way of a mission that ends at `end`. */
function blocks(
  predecessor: PredecessorState,
  end: LocalDateTime | null,
): boolean {
  const { status, starts_at } = predecessor.derived;
  if (predecessor.recurrence.type === "once") {
    return status === "dormant" || BLOCKING.has(status);
  }
  if (!BLOCKING.has(status)) return false;
  // A repeating one that starts at or after this window ends cannot hold it up.
  return !(end !== null && starts_at !== null && starts_at >= end);
}

function resultOf(
  window: OccurrenceWindow | null,
  occurrence: string | null,
  status: DerivedStatus["status"],
  extra: Partial<DerivedStatus> = {},
): DerivedStatus {
  return {
    status,
    reason: null,
    occurrence_date: occurrence,
    starts_at: window?.starts_at ?? null,
    ends_at: window?.ends_at ?? null,
    unlocks_at: null,
    waiting_for: [],
    ...extra,
  };
}

/** The status of one mission, from a clock and a ledger that are already read. */
function statusWith(
  mission: EngineMission,
  place: EnginePlace | null,
  predecessors: readonly PredecessorState[],
  clock: Clock,
  events: readonly EngineEvent[],
): DerivedStatus {
  const { at, today } = clock;
  const repeating = mission.recurrence.type !== "once";

  const occurrence = currentOccurrence(mission, events, clock);
  if (occurrence === null) {
    return resultOf(null, null, "dormant", {
      unlocks_at: nextStart(mission, today),
    });
  }

  const window = windowOn(mission, occurrence);
  const decision = decisionFor(events, occurrence);
  const stateAt = (
    status: DerivedStatus["status"],
    extra: Partial<DerivedStatus> = {},
  ) => resultOf(window, occurrence, status, extra);

  if (decision?.verb === "completed") return stateAt("done");
  if (decision?.verb === "skipped") return stateAt("skipped");
  if (decision?.verb === "started") return stateAt("active");

  if (!repeating && mission.starts_on > today) {
    return stateAt("dormant", { unlocks_at: window.starts_at });
  }

  if (repeating && window.ends_at !== null && at >= window.ends_at) {
    return stateAt("missed");
  }

  const waiting = mission.after
    .map((id) => predecessors.find((p) => p.id === id))
    .filter((p): p is PredecessorState => p !== undefined)
    .filter((p) => blocks(p, window.ends_at));
  if (waiting.length > 0) {
    return stateAt("locked", {
      reason: "waiting_for",
      waiting_for: waiting.map((p) => p.id),
    });
  }

  if (occurrence === today && at < window.starts_at) {
    return stateAt("upcoming", { unlocks_at: window.starts_at });
  }

  if (!isOpenAt(place, at)) {
    return stateAt("locked", {
      reason: "place_closed",
      unlocks_at: place ? nextOpening(place, at) : null,
    });
  }

  if (!repeating && window.ends_at !== null && at >= window.ends_at) {
    return stateAt("overdue");
  }

  return stateAt("available");
}

/** The status of one mission. Predecessors must already be derived. */
export function deriveStatus(input: DeriveStatusInput): DerivedStatus {
  return statusWith(
    input.mission,
    input.place,
    input.predecessors,
    clockOf(input.now, input.timezone),
    liveEvents(input.events),
  );
}

/** The status of every mission, with predecessors resolved in order. */
export function deriveWorld(input: DeriveWorldInput): DerivedWorld {
  const { missions, places, events, now, timezone } = input;
  const clock = clockOf(now, timezone);
  const ledger = ledgerOf(events);
  const byId = new Map(missions.map((mission) => [mission.id, mission]));
  const placeById = new Map<string, EnginePlace>(
    places.map((place) => [place.id, place]),
  );
  const derived: DerivedWorld = {};
  const inProgress = new Set<string>();
  const none: EngineEvent[] = [];

  // Visiting in ID order makes the result the same for any input order, also
  // when a loop has to be broken.
  function deriveOne(mission: EngineMission): DerivedStatus {
    const known = derived[mission.id];
    if (known) return known;
    inProgress.add(mission.id);
    const predecessors: PredecessorState[] = [];
    for (const id of mission.after) {
      // A link back into a mission still in progress closes a loop: leave it out.
      if (inProgress.has(id)) continue;
      const predecessor = byId.get(id);
      if (!predecessor) continue;
      predecessors.push({
        id,
        recurrence: predecessor.recurrence,
        derived: deriveOne(predecessor),
      });
    }
    inProgress.delete(mission.id);
    const status = statusWith(
      mission,
      mission.place ? (placeById.get(mission.place) ?? null) : null,
      predecessors,
      clock,
      ledger.get(mission.id) ?? none,
    );
    derived[mission.id] = status;
    return status;
  }

  const inIdOrder = [...byId.values()].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  for (const mission of inIdOrder) deriveOne(mission);
  return derived;
}
