import { getConfig } from "@/config";
import { useSignedIn } from "@/hooks/useSignedIn";
import { cellRect } from "@/map/areas";
import type { LockedLayer } from "@/map/locked/LockedLayer";
import { groundAtom } from "@/map/mapAtom";
import {
  absolute,
  addressOf,
  DETAIL_SOURCE,
  DETAIL_ZOOM,
  groundOf,
  setUnlocked,
  WORLD_SOURCE,
  type Unlocked,
} from "@/map/tiles";
import type { AreaRead } from "@/types/area/area";
import { queries } from "@/Utils/request/queries";
import { useQuery } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import type { Map as MapLibreMap, VectorTileSource } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";

/** While an area is on its way, ask for the list this often. */
const ASK_AGAIN_MS = 2000;
/** One that takes longer than this may wait for hours, so ask less often. */
const SOON_MS = 60_000;
const ASK_LATER_MS = 15_000;
/** The mist clears when the streets are there, or after this time. */
const PATIENCE_MS = 3000;

/** The key of a world where everything is locked, as at the start. */
const NOTHING = "[]";

const isOnItsWay = ({ state }: AreaRead) =>
  state === "waiting" || state === "cutting";

/** Milliseconds until the list is asked for again, or false when nothing is on its way. */
export function askAgainIn(areas: readonly AreaRead[] = [], now = Date.now()) {
  const waiting = areas.filter(isOnItsWay);
  if (!waiting.length) return false;
  const isNew = ({ modified_date }: AreaRead) =>
    now - Date.parse(modified_date) < SOON_MS;
  return waiting.some(isNew) ? ASK_AGAIN_MS : ASK_LATER_MS;
}

/**
 * The ground of `tiles_url`, the one map file of an older installation. Null
 * without one, and while its header is on its way.
 */
export function useCity(attempt: number) {
  const { tiles_url: file } = getConfig();
  const [city, setCity] = useState<Unlocked | null>(null);
  const [cityFailed, setCityFailed] = useState(false);
  useEffect(() => {
    if (!file) return;
    let gone = false;
    void groundOf(absolute(file)).then(
      (ground) => {
        if (gone) return;
        setCity(ground);
        setCityFailed(false);
      },
      () => gone || setCityFailed(true),
    );
    return () => {
      gone = true;
    };
  }, [file, attempt]);
  return { city, cityFailed };
}

/** Calls back once, when the detail in view is loaded. Returns how to stop. */
export function whenDetailed(map: MapLibreMap, then: () => void) {
  const stop = () => {
    clearTimeout(timer);
    map.off("sourcedata", check);
  };
  const done = () => {
    stop();
    then();
  };
  const check = (event: { sourceDataType?: string }) => {
    // Right after this event the tiles still look loaded, but they are the old ones.
    if (event.sourceDataType === "metadata") return;
    if (map.isSourceLoaded(DETAIL_SOURCE)) done();
  };
  const timer = setTimeout(done, map.getZoom() < DETAIL_ZOOM ? 0 : PATIENCE_MS);
  map.on("sourcedata", check);
  return stop;
}

/** Keeps the tiles and the mist in step with the areas. */
export function useUnlocked(
  stage: { map: MapLibreMap; locked: LockedLayer } | null,
  city: Unlocked | null,
) {
  const { tiles_base: base } = getConfig();
  const signedIn = useSignedIn();
  const { data, failureCount, isPaused } = useQuery({
    ...queries.areas(),
    enabled: signedIn,
    refetchInterval: ({ state }) => askAgainIn(state.data),
  });
  const areas = signedIn ? data : undefined;
  // Without an answer, the ground stays as it is for now.
  const known = !!areas || failureCount > 0 || isPaused;
  const setGround = useSetAtom(groundAtom);
  /** What the tiles are cut for. The list changes more often than the ground. */
  const shown = useRef(NOTHING);
  const stopWaiting = useRef(() => {});

  useEffect(() => {
    const waiting = areas?.filter(isOnItsWay) ?? [];
    stage?.locked.setAsked(waiting.map(({ cell }) => cellRect(cell)));
  }, [stage, areas]);

  useEffect(
    () => () => {
      stopWaiting.current();
      setUnlocked([]);
      shown.current = NOTHING;
    },
    [stage],
  );

  useEffect(() => {
    if (!stage) return;
    const { map, locked } = stage;
    const open: Unlocked[] = [];
    for (const { cell, file, state } of areas ?? [])
      if (state === "ready" && file)
        open.push({ rect: cellRect(cell), url: absolute(base + file) });
    if (city) open.push(city);

    const key = JSON.stringify(open);
    if (key === shown.current) return;
    shown.current = key;
    const { large } = setUnlocked(open);
    if (!map.getStyle()) {
      locked.setOpen(large);
      return;
    }
    for (const id of [WORLD_SOURCE, DETAIL_SOURCE])
      map.getSource<VectorTileSource>(id)?.setUrl(addressOf(id));
    stopWaiting.current();
    stopWaiting.current = whenDetailed(map, () => locked.setOpen(large));
  }, [stage, areas, city, base]);

  // After the effect above, so that the tiles are those of this ground already.
  useEffect(() => {
    if (stage && known) setGround({});
    return () => setGround(null);
  }, [stage, known, areas, city, setGround]);
}
