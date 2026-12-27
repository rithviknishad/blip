/**
 * Areas that nobody has to ask for: under a new mission, and ahead of me on a
 * ride. Those of them that I never look at again go from this device. Only a cell
 * goes out, only to my server, and nothing on the screen asks about it. `AreaPill`
 * runs it, so it runs on every signed-in screen. Packet 3K.
 */
import { positionAtom } from "@/atoms/position";
import { dispatch } from "@/commands";
import {
  follow,
  headingOf,
  nextCell,
  type Track,
} from "@/components/Area/auto/ahead";
import {
  aheadAtom,
  count,
  mayAsk,
  recall,
  remember,
  wanted,
} from "@/components/Area/auto/memory";
import { savesData } from "@/components/Area/auto/network";
import { placesOf, seenNow, unused } from "@/components/Area/auto/rules";
import type { Sight } from "@/components/Area/sight";
import { hereAtom } from "@/components/Area/useKeptAreas";
import { dateInTimezone } from "@/lib/dates";
import { dropArea, filesHere, note } from "@/lib/keptAreas";
import type { Fix } from "@/location/arrival";
import { watchFixes } from "@/location/watchFixes";
import { cellAt, rectOf, type Rect } from "@/map/areas";
import { contains } from "@/map/ground";
import type { Cell } from "@/types/area/area";
import type { Coordinates } from "@/types/place/place";
import { getConnection, useOnline } from "@/Utils/request/connectivity";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { useQuery } from "@tanstack/react-query";
import { atom, getDefaultStore, useAtomValue } from "jotai";
import { useEffect, useEffectEvent, useRef } from "react";

const KEYS = {
  areas: queries.areas().queryKey,
  missions: queries.missions().queryKey,
  places: queries.places().queryKey,
  me: queries.me().queryKey,
};

/** The list of the last visit may lack an area, so it has to be the one of now. */
const knowsAreas = () =>
  getConnection() === "online" &&
  queryClient.getQueryState(KEYS.areas)?.isInvalidated === false;

/**
 * Ground that needs no asking: open, on its way, or one that the server could not
 * cut. `city` is the one map file of an older installation.
 */
function isTaken(spot: Coordinates, city: Rect | null) {
  const cell = cellAt(spot);
  if (queryClient.getQueryData(KEYS.areas)?.some((area) => area.cell === cell))
    return true;
  const { latitude: north, longitude: east } = spot;
  const point = rectOf({ west: east, south: north, east, north });
  return city !== null && contains(city, point);
}

/** `lost` means that it never got to the server, so it can be tried again. */
async function ask(cell: Cell, source: "gps" | "map") {
  const result = await dispatch("unlock_area", { cells: [cell] }, { source });
  if (result.ok) {
    remember(({ seen }) => ({ seen: { ...seen, [cell]: Date.now() } }));
    return "asked";
  }
  const { code } = result.error;
  return code === "offline" || code === "session_ended" ? "lost" : "refused";
}

/* Missions, and what is not looked at ------------------------------------- */

/** Asks for the ground of missions that are new or have moved, once for each. */
async function askForMissions(city: Rect | null) {
  const missions = queryClient.getQueryData(KEYS.missions);
  const places = queryClient.getQueryData(KEYS.places);
  if (!missions || !places || !knowsAreas()) return;
  const before = recall().missions;
  const after: Record<string, Cell> = {};
  let isLost = false;
  for (const [id, place] of placesOf(missions, places)) {
    const cell = cellAt(place);
    const old = before?.[id];
    if (before && old !== cell && !isTaken(place, city)) {
      isLost ||= (await ask(cell, "map")) === "lost";
      if (isLost) {
        // The next round tries it again.
        if (old) after[id] = old;
        continue;
      }
    }
    after[id] = cell;
  }
  // Somebody may have signed out in the meantime.
  if (recall().missions === before) remember(() => ({ missions: after }));
}

async function putAway() {
  const areas = queryClient.getQueryData(KEYS.areas);
  const places = queryClient.getQueryData(KEYS.places);
  if (!areas || !places || !knowsAreas()) return;
  const old = unused(recall(), areas, places, Date.now());
  for (const { cell, file } of old) {
    // As after a no: from now on it doesn't come to this device by itself.
    note([cell], "asked");
    if (file) await dropArea(file);
  }
  if (old.length) getDefaultStore().set(hereAtom, await filesHere());
  const listed = new Set(areas.map(({ cell }) => cell));
  const removed = (Object.keys(recall().seen) as Cell[]).filter(
    (cell) => !listed.has(cell),
  );
  const over = [...old.map(({ cell }) => cell), ...removed];
  if (over.length) wanted(over);
}

/** One round after the other, because each looks at what the last one left. */
let rounds: Promise<unknown> = Promise.resolve();

function useMissionAreas(city: Rect | null | undefined) {
  const { data: missions } = useQuery(queries.missions());
  const { data: places } = useQuery(queries.places());
  const { data: areas, isFetchedAfterMount } = useQuery(queries.areas());
  const online = useOnline();
  useEffect(() => {
    if (city === undefined) return;
    rounds = rounds
      .then(() => askForMissions(city))
      .then(putAway)
      .catch(() => undefined);
  }, [missions, places, areas, isFetchedAfterMount, online, city]);
}

/* A ride ------------------------------------------------------------------ */

/** I have allowed the position, and the map has found one. */
const foundAtom = atom((get) => get(positionAtom) !== null);
/** After no answer, or a no. */
const PAUSE_MS = 5 * 60_000;

function useRide(city: Rect | null | undefined) {
  const isOn = useAtomValue(aheadAtom);
  const found = useAtomValue(foundAtom);
  /** My last minutes. They never leave the memory of this page. */
  const track = useRef<Track>([]);
  const quietUntil = useRef(-Infinity);

  const onFix = useEffectEvent(async (fix: Fix) => {
    const now = Date.now();
    track.current = follow(track.current, fix, now);
    if (now < quietUntil.current || city === undefined) return;
    if (savesData() || !knowsAreas()) return;
    const heading = headingOf(track.current);
    const cell = heading && nextCell(heading, (spot) => isTaken(spot, city));
    const me = queryClient.getQueryData(KEYS.me);
    if (!cell || !me) return;
    const today = dateInTimezone(new Date(now), me.timezone);
    if (!mayAsk(recall(), today)) return;

    quietUntil.current = Infinity;
    // Before it goes out, so that no reload forgets it.
    count(today, 1);
    const answer = await ask(cell, "gps");
    if (answer === "lost") count(today, -1);
    quietUntil.current = answer === "asked" ? now : Date.now() + PAUSE_MS;
  });
  useEffect(() => {
    if (isOn && found) return watchFixes((fix) => void onFix(fix));
  }, [isOn, found]);
}

/* ------------------------------------------------------------------------- */

/** Farther out, a whole country is in view, and that is no look at one area. */
const LOOKING_ZOOM = 9;

export function useAutoAreas(
  sight: Sight | null,
  city: Rect | null | undefined,
) {
  useMissionAreas(city);
  useRide(city);
  useEffect(() => {
    if (!sight || sight.zoom < LOOKING_ZOOM) return;
    const seen = seenNow(recall(), sight.spots.map(cellAt), Date.now());
    if (seen) remember(() => ({ seen }));
  }, [sight]);
}
