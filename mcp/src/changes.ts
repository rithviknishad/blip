/**
 * Changes of an agent. They go through the app's own commands, so an agent can do what
 * the app can and nothing else, and every change has its undo (ADR 0006, ADR 0027).
 */
import { missionDetail, placeView, reasonOf } from "./views.ts";
import { commandSentence, plain, quoted, Refusal } from "./words.ts";
import type { Day, Session } from "./world.ts";
import { createDispatcher } from "@/commands/dispatch";
import type { OutgoingWrite } from "@/commands/outbox/types";
import { undoEvent } from "@/commands/registry";
import type { Command } from "@/commands/schemas";
import type { DispatchDeps } from "@/commands/types";
import { deriveWorld } from "@/engine";
import { LocationError } from "@/lib/geolocation";
import type { EventRead } from "@/types/event/event";
import type { Coordinates } from "@/types/place/place";
import type { ApiRoute } from "@/Utils/request/types";
import { createHash } from "node:crypto";

/** What an agent asked for: the tool and its arguments. */
export interface Call {
  tool: string;
  args: unknown;
}

/** The same call within this time is a repeat, for example after a lost answer. */
const REPEAT_MS = 10 * 60_000;

/** An endless list of IDs that is always the same for the same words. */
function idsFor(words: string) {
  let count = 0;
  return () => {
    const hex = createHash("sha256")
      .update(`${words}#${count++}`)
      .digest("hex");
    // The form of a UUID of version 8, which is for IDs made like this.
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  };
}

const targetOf = ({ mission, place }: EventRead) => mission ?? place;

/**
 * Whether what a batch did is still so: it was not undone, what it made was not deleted,
 * and what it changed was not changed again.
 */
function stands(batch: readonly EventRead[], { events }: Day) {
  const undone = new Set(events.map(({ reverts }) => reverts));
  const made = new Set(
    batch.filter(({ verb }) => verb === "created").map(targetOf),
  );
  return batch.every((event) => {
    const target = targetOf(event);
    const later = events.filter(
      (other) =>
        targetOf(other) === target &&
        other.batch_id !== event.batch_id &&
        other.created_date > event.created_date &&
        (other.verb === "deleted" || !made.has(target)),
    );
    return !undone.has(event.id) && later.length === 0;
  });
}

/**
 * The IDs of a call. The server remembers nothing, so they are made of the call and of
 * the newest event before it. A repeat finds its first try in the events and gets the
 * same IDs, and with those the API changes nothing twice. The first ID is the batch's.
 */
function idsOf({ api, me, now }: Session, call: Call, day: Day) {
  const idsAfter = (newest = "none") =>
    idsFor(JSON.stringify([me.id, api.prefix, call.tool, call.args, newest]));
  const newestFirst = day.events
    .toSorted((a, b) =>
      `${b.created_date}${b.id}`.localeCompare(`${a.created_date}${a.id}`),
    )
    .slice(0, 500)
    .map(({ id }) => id);
  const recent = Map.groupBy(
    day.events.filter(
      ({ occurred_at, verb }) =>
        verb !== "undone" &&
        now.getTime() - Date.parse(occurred_at) < REPEAT_MS,
    ),
    ({ batch_id }) => batch_id,
  );
  for (const newest of [...newestFirst, undefined]) {
    const first = recent.get(idsAfter(newest)());
    if (first && stands(first, day)) return { newId: idsAfter(newest), first };
  }
  return { newId: idsAfter(newestFirst[0]), first: null };
}

/**
 * Where to look for places: the middle of the person's own ones. The search rounds it to
 * about 10 km. There is no map here to take the middle of, and no position.
 */
function middleOf(places: readonly Coordinates[]): Coordinates | null {
  const median = (values: number[]) =>
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)];
  const latitude = median(places.map((place) => place.latitude));
  const longitude = median(places.map((place) => place.longitude));
  return latitude === undefined || longitude === undefined
    ? null
    : { latitude, longitude };
}

/** What the app's commands need, without a phone. */
function depsFor(
  { api, client, now }: Session,
  day: Day,
  newId: () => string,
  mayDelete = false,
): DispatchDeps {
  return {
    queryClient: client,
    outbox: {
      send: <Response>({
        method,
        path,
        pathParams,
        body,
        headers,
      }: OutgoingWrite) =>
        api.call({ method, path } as ApiRoute<Response>, {
          pathParams,
          body,
          headers,
        }),
      pending: () => [],
      subscribe: () => () => {},
    },
    // Only a delete is asked for here, and only the tools for that have the yes.
    confirm: () => Promise.resolve(mayDelete),
    locate: () => Promise.reject(new LocationError("unavailable")),
    searchNear: () => middleOf(day.places),
    openDirections: () => {},
    deriveWorld,
    now: () => now,
    newId,
  };
}

/** Searches the public map. The answers have positions, so they don't go to an agent. */
export async function findPlaces(session: Session, day: Day, query: string) {
  const deps = depsFor(session, day, () => crypto.randomUUID());
  const { dispatch } = createDispatcher(deps);
  const found = await dispatch("find_place", { query }, { source: "agent" });
  if (!found.ok) throw new Refusal(commandSentence(found.error));
  return found.data;
}

/** What changed, and how to take it back. */
export interface Change {
  /** One sentence. */
  done: string;
  changed: boolean;
  missions?: unknown[];
  places?: unknown[];
  also_changed?: unknown[];
  undo?: { batch_id: string };
}

export const unchanged = (done: string): Change => ({ done, changed: false });

/** The answer to a change: the new state of what these events touched. */
function changeFrom(
  before: Day,
  after: Day,
  events: readonly EventRead[],
  done: string,
  batch_id: string | null,
): Change {
  // In the order in which they were asked for. The API gives the newest first.
  const touched = new Set(events.map(targetOf).reverse());
  const was = new Map(before.missions.map((mission) => [mission.id, mission]));
  // Such as a mission that this one unlocked.
  const others = after.missions.filter((mission) => {
    const old = was.get(mission.id);
    return (
      old &&
      !touched.has(mission.id) &&
      (old.derived.status !== mission.derived.status ||
        reasonOf(old, before) !== reasonOf(mission, after))
    );
  });
  return {
    done,
    changed: true,
    missions: [...touched].flatMap((id) => {
      const mission = after.missions.find((item) => item.id === id);
      return mission ? [missionDetail(mission, after)] : [];
    }),
    places: [...touched].flatMap((id) => {
      const place = after.places.find((item) => item.id === id);
      return place ? [placeView(place, after)] : [];
    }),
    also_changed: others.map((mission) => ({
      id: mission.id,
      title: plain(mission.title),
      was: was.get(mission.id)?.derived.status,
      status: mission.derived.status,
      why: reasonOf(mission, after),
    })),
    ...(batch_id && { undo: { batch_id } }),
  };
}

const REPEATED =
  "This is a repeat of a call that worked: nothing was done twice.";

/** What the same call did a moment ago, or null when it is new. */
export function doneBefore(
  session: Session,
  day: Day,
  call: Call,
  done: string,
): Change | null {
  const { first } = idsOf(session, call, day);
  return first && changeFrom(day, day, first, done, first[0]!.batch_id);
}

/**
 * Runs the commands of one call. All or nothing: when one is refused, what was done
 * before it is taken back.
 */
export async function change(
  session: Session,
  day: Day,
  call: Call,
  commands: readonly { name: string; args: unknown }[],
  done: () => string,
  { mayDelete = false } = {},
): Promise<Change> {
  const { newId, first } = idsOf(session, call, day);
  const deps = depsFor(session, day, newId, mayDelete);
  const batch = await createDispatcher(deps).dispatchBatch(
    commands as readonly Command[],
    { source: "agent" },
  );
  const { batch_id } = batch;
  if (!batch.ok) {
    const at = batch.results.findIndex(
      (result) => !result.ok && result.error.code !== "not_run",
    );
    const failed = batch.results[at];
    const error = failed && !failed.ok ? failed.error : undefined;
    const reason = error ? commandSentence(error) : "That didn't work.";
    // Without an answer nothing can be taken back. A repeat then does the rest.
    if (batch.undo && error?.code !== "offline") {
      const events = (await session.day()).events;
      const last = events.find((event) => event.batch_id === batch_id);
      if (last) await undo(session, day, last, "batch");
    }
    throw new Refusal(
      commands.length > 1
        ? `Nothing was changed. Number ${at + 1}: ${reason}`
        : reason,
    );
  }
  const after = await session.day();
  return changeFrom(
    day,
    after,
    after.events.filter((event) => event.batch_id === batch_id),
    first ? `${done()} ${REPEATED}` : done(),
    batch_id,
  );
}

async function undo(
  session: Session,
  day: Day,
  event: EventRead,
  scope: "event" | "batch",
) {
  const { newId } = idsOf(
    session,
    { tool: "undo", args: [event.id, scope] },
    day,
  );
  const deps = depsFor(session, day, newId);
  const batch_id = newId();
  return undoEvent(
    {
      deps,
      newId,
      write: (route, { pathParams, body } = {}) => {
        const command_id = newId();
        return deps.outbox.send({
          command_id,
          method: "POST",
          path: route.path,
          pathParams,
          body,
          headers: {
            "Blip-Command-Id": command_id,
            "Blip-Batch-Id": batch_id,
            "Blip-Source": "agent",
            "Blip-Occurred-At": session.now.toISOString(),
          },
        });
      },
    },
    event.id,
    scope,
  );
}

const VERBS: Record<EventRead["verb"], string> = {
  created: "adding",
  updated: "changing",
  deleted: "deleting",
  started: "starting",
  arrived: "arriving at",
  completed: "finishing",
  skipped: "skipping",
  undone: "undoing",
};

/** Such as `finishing "Post the parcel" (06:20, by agent)`. */
export function eventText(event: EventRead, ...days: Day[]) {
  const rows = days.flatMap(({ missions, places }) => [
    ...missions.map(({ id, title }) => ({ id, name: title })),
    ...places,
  ]);
  const about = rows.find(({ id }) => id === (event.mission ?? event.place));
  return `${VERBS[event.verb]} ${about ? quoted(about.name) : "something that is deleted"} (by ${event.source})`;
}

/** Takes back one event, or everything that was done with it. */
export async function undoChange(
  session: Session,
  day: Day,
  event: EventRead,
  scope: "event" | "batch",
): Promise<Change> {
  const events = await undo(session, day, event, scope);
  const reverted = new Set(events.map(({ reverts }) => reverts));
  const after = await session.day();
  const what = day.events
    .filter(({ id }) => reverted.has(id))
    .map((item) => eventText(item, day, after));
  const more = what.length > 5 ? ` and ${what.length - 5} more` : "";
  const done = `Undone: ${what.slice(0, 5).join(", ")}${more}.`;
  return changeFrom(day, after, events, done, null);
}
