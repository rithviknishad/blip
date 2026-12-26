/**
 * What each command does. Every one is wired to its route here.
 *
 * A runner gets checked arguments, sends its writes with `context.write`, and
 * brings the query cache up to date. It never asks for a yes: the dispatcher
 * has done that already.
 */
import type { CommandName } from "@/commands/schemas";
import {
  CommandError,
  type CommandContext,
  type CommandRunner,
  type DispatchDeps,
} from "@/commands/types";
import { dateInTimezone } from "@/lib/dates";
import { roundCoordinates } from "@/lib/geolocation";
import type { EventRead, RecordVerb } from "@/types/event/event";
import eventApi from "@/types/event/eventApi";
import type { MissionRead } from "@/types/mission/mission";
import missionApi from "@/types/mission/missionApi";
import type { PlaceRead, PlaceSearchResult } from "@/types/place/place";
import placeApi from "@/types/place/placeApi";
import { queries } from "@/Utils/request/queries";
import query from "@/Utils/request/query";
import type { QueryKey } from "@tanstack/react-query";

/* Cache ----------------------------------------------------------------- */

function saveToList<Item extends { id: string }>(
  { queryClient }: DispatchDeps,
  queryKey: QueryKey,
  item: Item,
) {
  queryClient.setQueryData<Item[]>(queryKey, (items) => {
    if (!items) return items;
    return items.some(({ id }) => id === item.id)
      ? items.map((old) => (old.id === item.id ? item : old))
      : [...items, item];
  });
}

function dropFromList(
  { queryClient }: DispatchDeps,
  queryKey: QueryKey,
  id: string,
) {
  queryClient.setQueryData<{ id: string }[]>(queryKey, (items) =>
    items?.filter((item) => item.id !== id),
  );
}

/** Loads again. This also replaces a load that began before the change. */
function refresh(
  { queryClient }: DispatchDeps,
  ...kinds: ("places" | "missions" | "events")[]
) {
  return Promise.all(
    kinds.map((kind) =>
      queryClient.invalidateQueries({ queryKey: queries[kind]().queryKey }),
    ),
  );
}

/* Shared steps ---------------------------------------------------------- */

async function findMission({ queryClient }: DispatchDeps, id: string) {
  const missions = await queryClient.ensureQueryData(queries.missions());
  const mission = missions.find((item) => item.id === id);
  if (!mission) throw new CommandError("not_found");
  return mission;
}

async function userTimezone({ queryClient }: DispatchDeps) {
  return (await queryClient.ensureQueryData(queries.me())).timezone;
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
  const event = await write(missionApi.record, {
    pathParams: { id: missionId },
    body: {
      verb,
      occurrence_date:
        occurrenceDate ?? (await currentOccurrence(deps, missionId)),
    },
  });
  deps.queryClient.setQueryData<EventRead[]>(
    queries.events().queryKey,
    (events) => events && [event, ...events],
  );
  void refresh(deps, "events");
  return event;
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
async function lastChange(deps: DispatchDeps) {
  const events = await deps.queryClient.fetchQuery({
    ...queries.events(),
    staleTime: 0,
  });
  const undone = new Set(events.map(({ reverts }) => reverts));
  return events.find(
    ({ id, verb }) =>
      verb !== "undone" && verb !== "arrived" && !undone.has(id),
  );
}

/** `batch` also reverts everything else that belonged to the same request. */
export async function undoEvent(
  { deps, write }: CommandContext,
  id: string,
  scope: "event" | "batch",
) {
  const { events } = await write(eventApi.undo, {
    pathParams: { id },
    body: { scope },
  });
  await refresh(deps, "places", "missions", "events");
  return events;
}

/* Runners --------------------------------------------------------------- */

type Registry = { [Name in CommandName]: CommandRunner<Name> };

export const registry: Registry = {
  async create_mission({ days, place_id, starts_on, ...fields }, context) {
    const { deps, write } = context;
    let mission: MissionRead = await write(missionApi.create, {
      body: {
        ...fields,
        id: context.newId(),
        place: place_id,
        starts_on:
          starts_on ?? dateInTimezone(deps.now(), await userTimezone(deps)),
      },
    });
    const { queryKey } = queries.missions();
    saveToList(deps, queryKey, mission);
    if (days) {
      mission = await write(missionApi.setDays, {
        pathParams: { id: mission.id },
        body: { days },
      });
      saveToList(deps, queryKey, mission);
    }
    void refresh(deps, "missions", "events");
    return mission;
  },

  async update_mission({ mission_id, place_id, ...fields }, context) {
    const { deps, write } = context;
    const mission = await write(missionApi.update, {
      pathParams: { id: mission_id },
      body: { ...fields, place: place_id },
    });
    saveToList(deps, queries.missions().queryKey, mission);
    void refresh(deps, "missions", "events");
    return mission;
  },

  async set_days({ mission_id, days }, { deps, write }) {
    const mission = await write(missionApi.setDays, {
      pathParams: { id: mission_id },
      body: { days },
    });
    saveToList(deps, queries.missions().queryKey, mission);
    void refresh(deps, "missions", "events");
    return mission;
  },

  async delete_mission({ mission_id }, { deps, write }) {
    await write(missionApi.delete, { pathParams: { id: mission_id } });
    dropFromList(deps, queries.missions().queryKey, mission_id);
    void refresh(deps, "missions", "events");
    return null;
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

    const place = place_id
      ? await write(placeApi.update, {
          pathParams: { id: place_id },
          body: { ...fields, ...origin },
        })
      : await write(placeApi.create, {
          // The schema allows a new place only with an origin.
          body: {
            ...fields,
            ...(origin as Required<typeof origin>),
            id: context.newId(),
          },
        });
    saveToList(deps, queries.places().queryKey, place);
    void refresh(deps, "places", "events");
    return place;
  },

  async delete_place({ place_id }, { deps, write }) {
    await write(placeApi.delete, { pathParams: { id: place_id } });
    dropFromList(deps, queries.places().queryKey, place_id);
    // The server clears the place on missions that used it.
    deps.queryClient.setQueryData<MissionRead[]>(
      queries.missions().queryKey,
      (missions) =>
        missions?.map((mission) =>
          mission.place === place_id ? { ...mission, place: null } : mission,
        ),
    );
    void refresh(deps, "places", "missions", "events");
    return null;
  },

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
