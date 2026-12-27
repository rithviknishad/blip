/**
 * Keeps the areas on this device in step with the list: a new one comes along,
 * a removed one goes, and one that the browser deleted is noticed. `AreaPill`
 * runs it, so it runs on every signed-in screen.
 */
import { areaGroups } from "@/commands/areas";
import { cameByItself } from "@/components/Area/auto/memory";
import { isFixed } from "@/components/Area/auto/network";
import { nameFromDetail } from "@/components/Area/cities";
import {
  cellOfFile,
  dropArea,
  filesHere,
  hasRoom,
  keepAreas,
  note,
  QUIET_BYTES,
  readNotes,
  type Kept,
  type Notes,
} from "@/lib/keptAreas";
import type { AreaRead, Cell } from "@/types/area/area";
import areaApi from "@/types/area/areaApi";
import { getConnection, useOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import query from "@/Utils/request/query";
import { queryClient } from "@/Utils/request/queryClient";
import { isSignedIn, subscribeSession } from "@/Utils/request/session";
import { useQuery } from "@tanstack/react-query";
import { atom, getDefaultStore } from "jotai";
import { useEffect } from "react";

/** Something to say about this device. It stays until it is answered. */
export interface KeepNotice {
  /** `ask`: a big one could come along. `lost`: the browser deleted some. */
  kind: "ask" | "lost";
  areas: AreaRead[];
}

const store = getDefaultStore();
/** The files that are here. Null while that is not known, or not possible. */
export const hereAtom = atom<ReadonlySet<string> | null>(null);
/** The files that are on their way to this device. */
export const loadingAtom = atom<ReadonlySet<string>>(new Set<string>());
export const keepNoticesAtom = atom<readonly KeepNotice[]>([]);

subscribeSession(() => {
  if (!isSignedIn()) store.set(keepNoticesAtom, []);
});

export const sizeOf = (areas: readonly AreaRead[]) =>
  areas.reduce((sum, { bytes }) => sum + bytes, 0);
const cellsOf = (areas: readonly AreaRead[]) => areas.map(({ cell }) => cell);

export interface Plan {
  /** Files that belong to no area any more, or to an older cut of one. */
  drop: string[];
  /** Cells that are not unlocked any more, or anew, so what was there is over. */
  forget: Cell[];
  lost: AreaRead[];
  load: AreaRead[][];
  ask: AreaRead[][];
}

/** What has to happen. `here` holds files, and `notes` what was here before. */
export function planFor(
  areas: readonly AreaRead[],
  here: ReadonlySet<string>,
  notes: Notes,
): Plan {
  const files = new Map(areas.map(({ cell, file }) => [cell, file]));
  const onItsWay = new Set(
    areas
      .filter(({ state }) => state === "waiting" || state === "cutting")
      .map(({ cell }) => cell),
  );
  const cellsHere = new Set([...here].map(cellOfFile));
  const plan: Plan = { drop: [], forget: [], lost: [], load: [], ask: [] };

  for (const file of here) {
    const now = files.get(cellOfFile(file)!);
    // While the server cuts an area again, its old file stays, and it stays
    // until the new one is here.
    if (now === undefined || (now && now !== file && here.has(now)))
      plan.drop.push(file);
  }
  // One that was removed and asked for again comes as if it was new.
  for (const cell of Object.keys(notes) as Cell[])
    if (!files.has(cell) || (onItsWay.has(cell) && !cellsHere.has(cell)))
      plan.forget.push(cell);

  for (const group of areaGroups(areas)) {
    // Its size is known when all of it is there.
    if (group.some(({ cell }) => onItsWay.has(cell))) continue;
    const missing = group.filter(({ file }) => file && !here.has(file));
    const newer: AreaRead[] = [];
    const fresh: AreaRead[] = [];
    for (const area of missing) {
      if (!notes[area.cell]) fresh.push(area);
      else if (notes[area.cell] !== "kept") continue;
      else if (cellsHere.has(area.cell)) newer.push(area);
      else plan.lost.push(area);
    }
    if (newer.length) plan.load.push(newer);
    if (fresh.length)
      (sizeOf(fresh) > QUIET_BYTES ? plan.ask : plan.load).push(fresh);
  }
  return plan;
}

const { queryKey } = queries.areas();

/** An area that the user unlocked without a name gets that of its biggest town. */
async function nameNewOnes(areas: readonly AreaRead[]) {
  for (const { id, cell, state, name: old } of areas) {
    if (state !== "ready" || old) continue;
    const name = await nameFromDetail(cell).catch(() => "");
    if (!name) continue;
    const options = { pathParams: { id }, body: { name } };
    const named = await query(areaApi.update, options)();
    queryClient.setQueryData<AreaRead[]>(queryKey, (list) =>
      list?.map((area) => (area.id === id ? named : area)),
    );
  }
}

const lookAgain = async () => store.set(hereAtom, await filesHere());

/** Fetches areas to this device, and says meanwhile that they are on their way. */
export async function bring(areas: readonly AreaRead[]): Promise<Kept> {
  const files = areas.flatMap(({ file }) => file ?? []);
  store.set(loadingAtom, (now) => new Set([...now, ...files]));
  try {
    return await keepAreas(areas);
  } catch {
    return "failed";
  } finally {
    store.set(
      loadingAtom,
      (now) => new Set([...now].filter((file) => !files.includes(file))),
    );
    await lookAgain();
  }
}

const say = (notice: KeepNotice) =>
  store.set(keepNoticesAtom, (now) => [...now, notice]);

/** One round, with the list as it is when its turn comes. */
async function tend() {
  const here = await filesHere();
  store.set(hereAtom, here);
  const online = () => getConnection() === "online" && isSignedIn();
  // The list of the last visit counts as out of date until the server answers.
  // It may lack an area that is here, and is no reason to delete one.
  const sure = queryClient.getQueryState(queryKey)?.isInvalidated === false;
  if (sure && online())
    await nameNewOnes(queryClient.getQueryData(queryKey) ?? []).catch(
      () => undefined,
    );
  const areas = queryClient.getQueryData(queryKey);
  // Without a list, somebody has just signed out.
  if (!here || !areas) return;

  const plan = planFor(areas, here, readNotes());
  if (sure) {
    if (plan.forget.length) note(plan.forget);
    for (const file of plan.drop) await dropArea(file);
    if (plan.drop.length) await lookAgain();
  }
  // To load them again needs a connection, so it is said when there is one.
  if (!sure || !online()) return;
  if (plan.lost.length) {
    note(cellsOf(plan.lost), "lost");
    say({ kind: "lost", areas: plan.lost });
  }
  for (const group of plan.load) await bring(group);
  for (const group of plan.ask) {
    if (!(await hasRoom(sizeOf(group)))) continue;
    // Nobody asked for these, so Blip does not ask either.
    if (group.every(cameByItself)) {
      if (isFixed()) await bring(group);
      continue;
    }
    note(cellsOf(group), "asked");
    say({ kind: "ask", areas: group });
  }
}

/** One round after the other, because each looks at what the last one left. */
let rounds: Promise<unknown> = Promise.resolve();

export function useKeptAreas() {
  const { data, isFetchedAfterMount, isError } = useQuery(queries.areas());
  const online = useOnline();
  // Also when the server answers with the list that was known already.
  useEffect(() => {
    if (data) rounds = rounds.then(tend).catch(() => undefined);
  }, [data, isFetchedAfterMount, isError, online]);
}
