/**
 * The three commands about areas of the map (ADR 0025). They go straight to the
 * API, not through the outbox: an area has no command headers, no event and no
 * undo, and without a connection there is nothing to unlock.
 */
import type { CommandArgs } from "@/commands/schemas";
import { CommandError, type DispatchDeps } from "@/commands/types";
import { cellsWithin, neighbours } from "@/map/areas";
import type { AreaRead, Cell } from "@/types/area/area";
import areaApi from "@/types/area/areaApi";
import type { Coordinates } from "@/types/place/place";
import placeApi from "@/types/place/placeApi";
import { queries } from "@/Utils/request/queries";
import query from "@/Utils/request/query";
import { HTTPError } from "@/Utils/request/types";

/**
 * Cells of one name that touch are one area to the user, such as a city that lies
 * on two of them. The order of the list stays.
 */
export function areaGroups(areas: readonly AreaRead[]): AreaRead[][] {
  const left = new Map(areas.map((area) => [area.cell, area]));
  return areas.flatMap((first) => {
    if (!left.delete(first.cell)) return [];
    const group = [first];
    // The group grows while it is walked through.
    if (first.name)
      for (const { cell } of group)
        for (const next of neighbours(cell)) {
          const area = left.get(next);
          if (area?.name !== first.name) continue;
          left.delete(next);
          group.push(area);
        }
    return [group];
  });
}

/* The list ---------------------------------------------------------------- */

const { queryKey } = queries.areas();

/** The list as the server has it now. Without a connection this fails. */
const listNow = ({ queryClient }: DispatchDeps) =>
  queryClient.fetchQuery({ ...queries.areas(), staleTime: 0 });

/** Writes an answer into the list that the map and the settings read. */
async function change(
  { queryClient }: DispatchDeps,
  edit: (areas: AreaRead[]) => AreaRead[],
) {
  // A list that is on its way was asked for before the change.
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData<AreaRead[]>(queryKey, (areas) => edit(areas ?? []));
}

const put = (deps: DispatchDeps, area: AreaRead) =>
  change(deps, (areas) =>
    areas.some(({ id }) => id === area.id)
      ? areas.map((old) => (old.id === area.id ? area : old))
      : [area, ...areas],
  );

/** Whose API this is. The app has one, and the MCP server one for each agent. */
const from = ({ queryClient: client }: DispatchDeps) => ({
  client,
  signal: new AbortController().signal,
});

async function patchHome(deps: DispatchDeps, id: string, is_home: boolean) {
  const options = { pathParams: { id }, body: { is_home } };
  const area = await query(areaApi.update, options)(from(deps));
  await put(deps, area);
  return area;
}

/** The whole area that a command means, with every cell of it. */
async function findGroup(
  { area_id, area_name }: CommandArgs<"remove_area">,
  deps: DispatchDeps,
) {
  const areas = await listNow(deps);
  const wanted = area_name?.toLowerCase();
  const group = areaGroups(areas).find((cells) =>
    cells.some(({ id, name }) =>
      area_id ? id === area_id : name.toLowerCase() === wanted,
    ),
  );
  if (!group) throw new CommandError("not_found");
  return { areas, group };
}

/* Commands ---------------------------------------------------------------- */

/** A city goes on for about so far from its middle. */
const CITY_M = 12_000;
/** A corner has four cells. Near the poles they are smaller, and could be more. */
const MOST_CELLS = 4;

interface Spot extends Coordinates {
  name: string;
}

/** Looks a name up: first among the saved places, then on the public map. */
async function findByName(name: string, { queryClient }: DispatchDeps) {
  const wanted = name.toLowerCase();
  const places = await queryClient.ensureQueryData(queries.places());
  const saved = places.find((place) =>
    [place.name, ...place.aliases].some((is) => is.toLowerCase() === wanted),
  );
  if (saved) return saved;
  // Without `near`: "Paris" is the famous one, wherever the map looks.
  const { results } = await queryClient.fetchQuery({
    queryKey: ["area-search", wanted],
    queryFn: query(placeApi.searchExternal, { queryParams: { q: name } }),
    staleTime: 5 * 60_000,
  });
  if (!results[0]) throw new CommandError("not_found");
  return results[0];
}

/** The cells to ask for, the most wanted first, and what they are called. */
async function wantedCells(
  args: CommandArgs<"unlock_area">,
  deps: DispatchDeps,
  findSearchResult: (deps: DispatchDeps, osmId: string) => Spot,
): Promise<{ cells: Cell[]; name: string }> {
  const { cells, place_name = "", place_id, search_result_id } = args;
  if (cells) return { cells, name: place_name };
  let spot: Spot | undefined;
  if (search_result_id) spot = findSearchResult(deps, search_result_id);
  else if (place_id) {
    const places = await deps.queryClient.ensureQueryData(queries.places());
    spot = places.find(({ id }) => id === place_id);
  } else spot = await findByName(place_name, deps);
  if (!spot) throw new CommandError("not_found");
  const around = cellsWithin(spot, CITY_M).slice(0, MOST_CELLS);
  return { cells: around, name: spot.name };
}

/**
 * Asks for areas. The server cuts them one after the other, also while the app
 * is somewhere else or closed. The first area ever is the home area.
 */
export async function unlockArea(
  args: CommandArgs<"unlock_area">,
  deps: DispatchDeps,
  findSearchResult: (deps: DispatchDeps, osmId: string) => Spot,
) {
  const { cells, name } = await wantedCells(args, deps, findSearchResult);
  const isFirst = !(await listNow(deps)).some(({ is_home }) => is_home);

  const asked: AreaRead[] = [];
  for (const cell of cells) {
    try {
      const options = { body: { cell, name } };
      const area = await query(areaApi.request, options)(from(deps));
      await put(deps, area);
      asked.push(area);
    } catch (error) {
      // The first is where the user looks. When only a neighbour is refused, it
      // stays locked, and can be asked for there.
      if (!asked.length) throw error;
      break;
    }
  }
  if (isFirst) {
    const [home = []] = areaGroups(asked);
    try {
      for (const { id } of home) await patchHome(deps, id, true);
    } catch {
      // The area is on its way all the same, and there is no home yet. The next
      // one becomes it, or the user chooses one in the settings.
    }
  }
  return asked;
}

export async function removeArea(
  args: CommandArgs<"remove_area">,
  deps: DispatchDeps,
) {
  const { group } = await findGroup(args, deps);
  // The server refuses to remove a home, so ask that first.
  group.sort((a, b) => Number(b.is_home) - Number(a.is_home));
  for (const { id } of group) {
    try {
      await query(areaApi.remove, { pathParams: { id } })(from(deps));
    } catch (error) {
      // It is gone already, such as from another device.
      if (!(error instanceof HTTPError && error.status === 404)) throw error;
    }
    await change(deps, (areas) => areas.filter((area) => area.id !== id));
  }
  return null;
}

/** The new one first, so that there is always a home. */
export async function setHomeArea(
  args: CommandArgs<"set_home_area">,
  deps: DispatchDeps,
) {
  const { areas, group } = await findGroup(args, deps);
  const home: AreaRead[] = [];
  for (const { id } of group) home.push(await patchHome(deps, id, true));
  for (const old of areas)
    if (old.is_home && !group.includes(old))
      await patchHome(deps, old.id, false);
  return home;
}
