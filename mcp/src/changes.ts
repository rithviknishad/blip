/**
 * Changes of an agent. They go through the app's own commands, so an agent can do what
 * the app can and nothing else, and every change has its undo (ADR 0006, ADR 0027).
 */
import { dayAfter } from "./alerts.ts";
import { wrongDate } from "./turns.ts";
import { chapterDetail, missionDetail, placeView, reasonOf } from "./views.ts";
import {
  commandSentence,
  noAnswerTo,
  plain,
  quoted,
  Refusal,
  Unfinished,
} from "./words.ts";
import type { Day, Session } from "./world.ts";
import { createDispatcher } from "@/commands/dispatch";
import type { OutgoingWrite } from "@/commands/outbox/types";
import { undoEvent } from "@/commands/registry";
import type { Command } from "@/commands/schemas";
import type { DispatchDeps } from "@/commands/types";
import { deriveWorld } from "@/engine";
import { LocationError } from "@/lib/geolocation";
import areaApi from "@/types/area/areaApi";
import type { EventRead } from "@/types/event/event";
import { queries } from "@/Utils/request/queries";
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

const targetOf = ({ mission, place, chapter }: EventRead) =>
  mission ?? place ?? chapter;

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

/** What the app's commands need, without a phone. */
function depsFor(
  { api, client, now }: Session,
  newId: () => string,
  mayDelete = false,
): DispatchDeps {
  return {
    queryClient: client,
    outbox: {
      async send<Response>({
        method,
        path,
        pathParams,
        body,
        headers,
      }: OutgoingWrite) {
        const route = { method, path } as ApiRoute<Response>;
        const answer = await api.call(route, { pathParams, body, headers });
        // The next command of the same call sees what this one has changed.
        for (const list of [
          queries.missions(),
          queries.places(),
          queries.chapters(),
          queries.events(),
        ])
          client.removeQueries({ queryKey: list.queryKey });
        return answer;
      },
      pending: () => [],
      subscribe: () => () => {},
    },
    // Only a delete is asked for here, and only the tools for that have the yes.
    confirm: () => Promise.resolve(mayDelete),
    locate: () => Promise.reject(new LocationError("unavailable")),
    // The API takes the middle of the saved places: a key never sees where they are.
    searchNear: () => null,
    openDirections: () => {},
    deriveWorld,
    now: () => now,
    newId,
  };
}

/** Searches the public map. The answers have positions, so they don't go to an agent. */
export async function findPlaces(session: Session, query: string) {
  const deps = depsFor(session, () => crypto.randomUUID());
  const { dispatch } = createDispatcher(deps);
  const found = await dispatch("find_place", { query }, { source: "agent" });
  if (!found.ok) throw new Refusal(commandSentence(found.error));
  return found.data;
}

const AGAIN =
  "Send exactly the same call again within 10 minutes: it does nothing twice";

/** What changed, and how to take it back. */
export interface Change {
  /** One sentence. */
  done: string;
  changed: boolean;
  chapters?: unknown[];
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
    chapters: [...touched].flatMap((id) => {
      const chapter = after.chapters.find((item) => item.id === id);
      return chapter ? [chapterDetail(chapter, after)] : [];
    }),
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

export const REPEATED =
  "This is a repeat of a call that worked: nothing was done twice.";

/** The events of the same call a moment ago, or null when it is new. */
export const eventsBefore = (session: Session, day: Day, call: Call) =>
  idsOf(session, call, day).first;

/** What the same call did a moment ago, or null when it is new. */
export function doneBefore(
  session: Session,
  day: Day,
  call: Call,
  done: string,
): Change | null {
  const first = eventsBefore(session, day, call);
  return first && changeFrom(day, day, first, done, first[0]!.batch_id);
}

/** Takes back what is there of a batch that stopped halfway. False when that failed. */
async function takenBack(session: Session, day: Day, batch_id: string) {
  try {
    const { events } = await session.day();
    const last = events.find((event) => event.batch_id === batch_id);
    if (last) await undo(session, day, last, "batch");
    await dayAfter(session);
    return true;
  } catch {
    return false;
  }
}

/**
 * Runs the commands of one call. All or nothing: when one is refused, what was done
 * before it is taken back. Only an answer that never came can leave a part behind, and
 * then the sentence says so.
 */
export async function change(
  session: Session,
  day: Day,
  call: Call,
  commands: readonly { name: string; args: unknown }[],
  done: () => string,
  { mayDelete = false } = {},
): Promise<Change> {
  const many = commands.length > 1;
  const numbered = (index: number, sentence: string) =>
    many ? `Nothing was changed. Number ${index + 1}: ${sentence}` : sentence;
  const wrong = wrongDate(commands, day);
  if (wrong) throw new Refusal(numbered(wrong.index, wrong.problem));

  const { newId, first } = idsOf(session, call, day);
  const deps = depsFor(session, newId, mayDelete);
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
    // Without an answer nothing can be taken back. A repeat then does the rest.
    if (error && noAnswerTo(error))
      throw new Unfinished(
        many
          ? `Number ${at + 1} got no answer from Blip's API, so a part of this may be done. ${AGAIN}, and does the rest.`
          : `Blip's API did not answer, so this may be done or not. ${AGAIN}.`,
      );
    const reason = error ? commandSentence(error) : "That didn't work.";
    if (batch.undo && !(await takenBack(session, day, batch_id)))
      throw new Unfinished(
        `Number ${at + 1}: ${reason} What came before it may still be there: look with get_history, and take it back with undo and the batch_id ${batch_id}.`,
      );
    throw new Refusal(numbered(at, reason));
  }
  const after = await dayAfter(session);
  return changeFrom(
    day,
    after,
    after.events.filter((event) => event.batch_id === batch_id),
    first ? `${done()} ${REPEATED}` : done(),
    batch_id,
  );
}

/**
 * Asks for the map of a city by its name. The server looks it up, because a key may not
 * know any cell. So this is no command of the app, and it has no event and no undo.
 */
export async function unlockArea({ api }: Session, name: string) {
  const found = await api.call(areaApi.requestByName, { body: { name } });
  const where = found.address ? ` (${plain(found.address)})` : "";
  return {
    done: `Asked for the map of ${quoted(found.name)}${where}. It is there in a minute or two.`,
    changed: true,
  };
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
  const deps = depsFor(session, newId);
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

const WHO: Record<EventRead["source"], string> = {
  agent: "an agent",
  text: "Blip's own AI",
  voice: "Blip's own AI",
  suggestion: "Blip's own AI",
  form: "the person",
  map: "the person",
  gps: "the person",
};

/** Such as `finishing "Post the parcel" (by the person)`. */
export function eventText(event: EventRead, ...days: Day[]) {
  const rows = days.flatMap(({ missions, chapters, places }) => [
    ...[...missions, ...chapters].map(({ id, title }) => ({ id, name: title })),
    ...places,
  ]);
  const about = rows.find(({ id }) => id === targetOf(event));
  return `${VERBS[event.verb]} ${about ? quoted(about.name) : "something that is deleted"} (by ${WHO[event.source]})`;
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
  const after = await dayAfter(session);
  const what = day.events
    .filter(({ id }) => reverted.has(id))
    .map((item) => eventText(item, day, after));
  const more = what.length > 5 ? ` and ${what.length - 5} more` : "";
  const done = `Undone: ${what.slice(0, 5).join(", ")}${more}.`;
  return changeFrom(day, after, events, done, null);
}

/**
 * What an undo would take away that no agent did, in words: the changes themselves, or
 * what somebody else did later to the same thing, which goes with them.
 */
export function notByAgents(undoing: readonly EventRead[], day: Day) {
  const undone = new Set(day.events.map(({ reverts }) => reverts));
  const others = day.events.filter(
    (event) =>
      event.source !== "agent" &&
      event.verb !== "undone" &&
      event.verb !== "arrived" &&
      !undone.has(event.id),
  );
  // A chapter that moved took its missions along, and the event names only the chapter.
  const chapterOf = new Map(
    day.missions.map(({ id, chapter }) => [id, chapter]),
  );
  const isAbout = (other: EventRead, event: EventRead) =>
    targetOf(other) === targetOf(event) ||
    (event.verb === "updated" &&
      event.chapter !== null &&
      other.mission !== null &&
      chapterOf.get(other.mission) === event.chapter);
  const lost = undoing.flatMap((event) =>
    others.filter(
      (other) =>
        other.id === event.id ||
        (isAbout(other, event) &&
          other.created_date > event.created_date &&
          // Taking back a new thing takes everything about it. Taking back a change can
          // meet a later change of the same fields.
          (event.verb === "created" ||
            (event.verb === "updated" && other.verb === "updated"))),
    ),
  );
  // A place or a chapter that goes is taken away from its missions too.
  const agents = new Set(
    day.events
      .filter(({ verb, source }) => verb === "created" && source === "agent")
      .map(targetOf),
  );
  const alone = (link: "place" | "chapter") =>
    undoing.flatMap(({ verb, [link]: id }) =>
      verb === "created" && id
        ? day.missions
            .filter(
              (mission) => mission[link] === id && !agents.has(mission.id),
            )
            .map(({ title }) => `the ${link} of ${quoted(title)}`)
        : [],
    );
  return [
    ...[...new Set(lost)].map((event) => eventText(event, day)),
    ...alone("place"),
    ...alone("chapter"),
  ];
}
