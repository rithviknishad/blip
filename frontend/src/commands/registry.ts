/**
 * What each command does. Every one is wired to its route here.
 *
 * A runner gets checked arguments and sends its writes with `context.write`,
 * which also brings the query cache up to date (`outbox/saved.ts`). It never
 * asks for a yes: the dispatcher has done that already.
 */
import { removeArea, setHomeArea, unlockArea } from "@/commands/areas";
import type { CommandName } from "@/commands/schemas";
import {
  CommandError,
  type CommandContext,
  type CommandRunner,
  type DispatchDeps,
} from "@/commands/types";
import { dateInTimezone } from "@/lib/dates";
import { roundCoordinates } from "@/lib/geolocation";
import type { RecordVerb } from "@/types/event/event";
import eventApi from "@/types/event/eventApi";
import type { MissionRead } from "@/types/mission/mission";
import missionApi from "@/types/mission/missionApi";
import type { PlaceRead, PlaceSearchResult } from "@/types/place/place";
import placeApi from "@/types/place/placeApi";
import { queries } from "@/Utils/request/queries";
import query from "@/Utils/request/query";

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
    if (days)
      mission = await write(missionApi.setDays, {
        pathParams: { id: mission.id },
        body: { days },
      });
    return mission;
  },

  update_mission: ({ mission_id, place_id, ...fields }, { write }) =>
    write(missionApi.update, {
      pathParams: { id: mission_id },
      body: { ...fields, place: place_id },
    }),

  set_days: ({ mission_id, days }, { write }) =>
    write(missionApi.setDays, {
      pathParams: { id: mission_id },
      body: { days },
    }),

  delete_mission: ({ mission_id }, { write }) =>
    write(missionApi.delete, { pathParams: { id: mission_id } }),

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
