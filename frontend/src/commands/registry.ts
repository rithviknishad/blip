/**
 * What each command does. Every one is wired to its route here.
 *
 * A runner gets checked arguments and sends its writes with `context.write`,
 * which also brings the query cache up to date (`outbox/saved.ts`). It never
 * asks for a yes: the dispatcher has done that already.
 */
import { removeArea, setHomeArea, unlockArea } from "@/commands/areas";
import { sameItem, type CommandName } from "@/commands/schemas";
import {
  CommandError,
  type CommandContext,
  type CommandRunner,
  type DispatchDeps,
} from "@/commands/types";
import { isSettled, listDate } from "@/engine";
import { dateInTimezone } from "@/lib/dates";
import { roundCoordinates } from "@/lib/geolocation";
import chapterApi from "@/types/chapter/chapterApi";
import type { ChecklistItem } from "@/types/checklist";
import type { RecordVerb } from "@/types/event/event";
import eventApi from "@/types/event/eventApi";
import type { MissionRead } from "@/types/mission/mission";
import missionApi from "@/types/mission/missionApi";
import type { PlaceRead, PlaceSearchResult } from "@/types/place/place";
import placeApi from "@/types/place/placeApi";
import { queries } from "@/Utils/request/queries";
import query from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";

/* Shared steps ---------------------------------------------------------- */

async function findMission({ queryClient }: DispatchDeps, id: string) {
  const missions = await queryClient.ensureQueryData(queries.missions());
  const mission = missions.find((item) => item.id === id);
  if (!mission) throw new CommandError("not_found");
  return mission;
}

async function findChapter({ queryClient }: DispatchDeps, id: string) {
  const chapters = await queryClient.ensureQueryData(queries.chapters());
  const chapter = chapters.find((item) => item.id === id);
  if (!chapter) throw new CommandError("not_found");
  return chapter;
}

async function userTimezone({ queryClient }: DispatchDeps) {
  return (await queryClient.ensureQueryData(queries.me())).timezone;
}

const today = async (deps: DispatchDeps) =>
  dateInTimezone(deps.now(), await userTimezone(deps));

/** A list as it is sent. An item that keeps its text keeps its ID, and so its tick. */
function itemsFor(
  texts: readonly string[],
  old: readonly ChecklistItem[],
  newId: () => string,
) {
  const known = new Map(old.map(({ id, text }) => [sameItem(text), id]));
  return texts.map((text) => ({
    id: known.get(sameItem(text)) ?? newId(),
    text,
  }));
}

/** The IDs of items that are named by their text, or by their ID. */
function itemIds(names: readonly string[], items: readonly ChecklistItem[]) {
  return names.map((name) => {
    const item = items.find(
      ({ id, text }) => id === name || sameItem(text) === sameItem(name),
    );
    if (!item) throw new CommandError("not_found");
    return item.id;
  });
}

async function deriveNow(deps: DispatchDeps) {
  const { queryClient } = deps;
  const [missions, places, events, timezone] = await Promise.all([
    queryClient.ensureQueryData(queries.missions()),
    queryClient.ensureQueryData(queries.places()),
    queryClient.ensureQueryData(queries.events()),
    userTimezone(deps),
  ]);
  const world = deps.deriveWorld({
    missions,
    places,
    events,
    now: deps.now().toISOString(),
    timezone,
  });
  return { missions, world };
}

async function currentOccurrence(deps: DispatchDeps, missionId: string) {
  await findMission(deps, missionId);
  const { world } = await deriveNow(deps);
  const date = world[missionId]?.occurrence_date;
  if (!date) throw new CommandError("no_occurrence");
  return date;
}

async function record(
  { deps, write }: CommandContext,
  verb: RecordVerb,
  missionId: string,
  occurrenceDate?: string,
) {
  return write(missionApi.record, {
    pathParams: { id: missionId },
    body: {
      verb,
      occurrence_date:
        occurrenceDate ?? (await currentOccurrence(deps, missionId)),
    },
  });
}

export function directionsUrl({
  latitude,
  longitude,
}: Pick<PlaceRead, "latitude" | "longitude">) {
  const search = new URLSearchParams({
    api: "1",
    destination: `${latitude},${longitude}`,
  });
  return `https://www.google.com/maps/dir/?${search}`;
}

const SEARCH_KEY = "place-search";

/** Results of earlier searches are kept, so that one can be saved by its ID. */
function findSearchResult({ queryClient }: DispatchDeps, osmId: string) {
  const result = queryClient
    .getQueriesData<PlaceSearchResult[]>({ queryKey: [SEARCH_KEY] })
    .flatMap(([, results]) => results ?? [])
    .find(({ osm_id }) => osm_id === osmId);
  if (!result) throw new CommandError("not_found");
  return result;
}

/** The last request that is not undone yet. An arrival is not a request. */
async function lastChange({ queryClient }: DispatchDeps) {
  const fresh = { ...queries.events(), staleTime: 0 };
  await queryClient.fetchQuery(fresh).catch(() => undefined);
  // From the cache, because that also has the changes that wait to be sent.
  const events = await queryClient.ensureQueryData(queries.events());
  const undone = new Set(events.map(({ reverts }) => reverts));
  return events.find(
    ({ id, verb }) =>
      verb !== "undone" && verb !== "arrived" && !undone.has(id),
  );
}

/**
 * `id` is an event, or a command whose event the device does not know. `batch`
 * also reverts everything else that belonged to the same request.
 */
export async function undoEvent(
  { write }: CommandContext,
  id: string,
  scope: "event" | "batch",
) {
  const { events } = await write(eventApi.undo, {
    pathParams: { id },
    body: { scope },
  });
  return events;
}

/* Runners --------------------------------------------------------------- */

type Registry = { [Name in CommandName]: CommandRunner<Name> };

export const registry: Registry = {
  async create_mission(
    { days, place_id, chapter_id, starts_on, checklist, ...fields },
    context,
  ) {
    const { deps, write } = context;
    // For a trip that is still to come, "today" is its first day. What is due before
    // that is a preparation, and can be done from now on.
    const now = await today(deps);
    const first = chapter_id
      ? (await findChapter(deps, chapter_id)).starts_on
      : now;
    const last = fields.due_on ?? fields.ends_on ?? first;
    let mission: MissionRead = await write(missionApi.create, {
      body: {
        ...fields,
        id: context.newId(),
        place: place_id,
        chapter: chapter_id,
        starts_on: starts_on ?? (first > now && last >= first ? first : now),
        checklist: checklist && itemsFor(checklist, [], context.newId),
      },
    });
    if (days)
      mission = await write(missionApi.setDays, {
        pathParams: { id: mission.id },
        body: { days },
      });
    return mission;
  },

  async update_mission(
    { mission_id, place_id, chapter_id, checklist, ...fields },
    { deps, write, newId },
  ) {
    const items =
      checklist &&
      itemsFor(
        checklist,
        (await findMission(deps, mission_id)).checklist ?? [],
        newId,
      );
    return write(missionApi.update, {
      pathParams: { id: mission_id },
      body: {
        ...fields,
        place: place_id,
        chapter: chapter_id,
        checklist: items,
      },
    });
  },

  set_days: ({ mission_id, days }, { write }) =>
    write(missionApi.setDays, {
      pathParams: { id: mission_id },
      body: { days },
    }),

  delete_mission: ({ mission_id }, { write }) =>
    write(missionApi.delete, { pathParams: { id: mission_id } }),

  async create_chapter(
    { starts_on, checklist, focus, ...fields },
    { deps, write, newId },
  ) {
    return write(chapterApi.create, {
      body: {
        ...fields,
        id: newId(),
        starts_on: starts_on ?? (await today(deps)),
        focused_at: focus && deps.now().toISOString(),
        checklist: checklist && itemsFor(checklist, [], newId),
      },
    });
  },

  async update_chapter(
    { chapter_id, checklist, focus, ended, ...fields },
    { deps, write, newId },
  ) {
    const now = deps.now().toISOString();
    const items =
      checklist &&
      itemsFor(
        checklist,
        (await findChapter(deps, chapter_id)).checklist,
        newId,
      );
    return write(chapterApi.update, {
      pathParams: { id: chapter_id },
      body: {
        ...fields,
        checklist: items,
        focused_at: focus && now,
        ended_at: ended === undefined ? undefined : ended ? now : null,
      },
    });
  },

  async move_chapter({ chapter_id, days }, { deps, write }) {
    const { ends_on } = await findChapter(deps, chapter_id);
    const { missions, world } = await deriveNow(deps);
    const date = await today(deps);
    // The server can't tell what is finished: only the engine can.
    const open = missions.filter((mission) => {
      const derived = world[mission.id];
      return (
        mission.chapter === chapter_id &&
        !(derived && isSettled(mission, derived, date, ends_on))
      );
    });
    return write(chapterApi.move, {
      pathParams: { id: chapter_id },
      body: { days, missions: open.map(({ id }) => id) },
    });
  },

  async delete_chapter({ chapter_id, with_missions }, { deps, write }) {
    if (with_missions) {
      const missions = await deps.queryClient.ensureQueryData(
        queries.missions(),
      );
      for (const { id, chapter } of missions)
        if (chapter === chapter_id)
          await write(missionApi.delete, { pathParams: { id } }).catch(
            (error: unknown) => {
              // Somebody else has deleted it already, and it is not in this list yet.
              if (!(error instanceof HTTPError && error.status === 404))
                throw error;
            },
          );
    }
    return write(chapterApi.delete, { pathParams: { id: chapter_id } });
  },

  async tick_items({ mission_id, chapter_id, items, ticked }, { deps, write }) {
    const date = await today(deps);
    if (chapter_id) {
      const { checklist } = await findChapter(deps, chapter_id);
      return write(chapterApi.tick, {
        pathParams: { id: chapter_id },
        body: {
          items: itemIds(items, checklist),
          ticked_for: ticked ? date : null,
        },
      });
    }
    const mission = await findMission(deps, mission_id!);
    const derived = (await deriveNow(deps)).world[mission.id];
    return write(missionApi.tick, {
      pathParams: { id: mission.id },
      body: {
        items: itemIds(items, mission.checklist ?? []),
        ticked_for: ticked && derived ? listDate(mission, derived, date) : null,
      },
    });
  },

  async save_place(args, context) {
    const { deps, write } = context;
    const {
      place_id,
      position,
      use_current_location,
      search_result_id,
      ...fields
    } = args;

    let origin: Partial<Pick<PlaceRead, "latitude" | "longitude" | "source">> =
      {};
    if (position) {
      origin = { ...roundCoordinates(position), source: position.source };
    } else if (use_current_location) {
      const here = roundCoordinates(await deps.locate());
      origin = { ...here, source: "current_location" };
    } else if (search_result_id) {
      const found = findSearchResult(deps, search_result_id);
      fields.category ??= found.category;
      origin = { ...roundCoordinates(found), source: "osm" };
    }

    return place_id
      ? write(placeApi.update, {
          pathParams: { id: place_id },
          body: { ...fields, ...origin },
        })
      : write(placeApi.create, {
          // The schema allows a new place only with an origin.
          body: {
            ...fields,
            ...(origin as Required<typeof origin>),
            id: context.newId(),
          },
        });
  },

  delete_place: ({ place_id }, { write }) =>
    write(placeApi.delete, { pathParams: { id: place_id } }),

  async start_navigation({ mission_id }, context) {
    const { deps } = context;
    const mission = await findMission(deps, mission_id);
    const places = await deps.queryClient.ensureQueryData(queries.places());
    const place = places.find(({ id }) => id === mission.place);
    const event = await record(context, "started", mission_id);
    const directions_url = place ? directionsUrl(place) : null;
    if (directions_url) deps.openDirections(directions_url);
    return { event, directions_url };
  },

  complete: ({ mission_id, occurrence_date }, context) =>
    record(context, "completed", mission_id, occurrence_date),

  skip: ({ mission_id, occurrence_date }, context) =>
    record(context, "skipped", mission_id, occurrence_date),

  arrive: ({ mission_id, occurrence_date }, context) =>
    record(context, "arrived", mission_id, occurrence_date),

  // Areas are no places or missions: no headers, no event, no undo.
  unlock_area: (args, { deps }) => unlockArea(args, deps, findSearchResult),
  remove_area: (args, { deps }) => removeArea(args, deps),
  set_home_area: (args, { deps }) => setHomeArea(args, deps),

  async undo({ event_id }, context) {
    if (event_id) return undoEvent(context, event_id, "event");
    const last = await lastChange(context.deps);
    if (!last) throw new CommandError("nothing_to_undo");
    return undoEvent(context, last.id, last.batch_id ? "batch" : "event");
  },

  async find_place({ query: text }, { deps }) {
    const near = deps.searchNear();
    // About 10 km: enough to rank results, and it says little about the user.
    const rounded =
      near && `${near.latitude.toFixed(1)},${near.longitude.toFixed(1)}`;
    return deps.queryClient.fetchQuery({
      queryKey: [SEARCH_KEY, text, rounded],
      queryFn: async (context) =>
        (
          await query(placeApi.searchExternal, {
            queryParams: { q: text, near: rounded },
          })(context)
        ).results,
      staleTime: 5 * 60_000,
    });
  },

  async list_missions({ kind, status }, { deps }) {
    const { missions, world } = await deriveNow(deps);
    return missions.flatMap((mission) => {
      const derived = world[mission.id];
      if (!derived) return [];
      if (kind && mission.kind !== kind) return [];
      if (status && derived.status !== status) return [];
      return [{ mission, derived }];
    });
  },
};
