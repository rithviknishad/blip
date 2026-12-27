import { positionAtom } from "@/atoms/position";
import { START, type Fix } from "@/location/arrival";
import { watchFixes } from "@/location/watchFixes";
import { mapAtom } from "@/map/mapAtom";
import { isVisited, NOWHERE, visit } from "@/map/visited/cells";
import { countPosition } from "@/map/visited/counting";
import { glowOf } from "@/map/visited/glow";
import { Levels } from "@/map/visited/levels";
import { memory, memoryAtom } from "@/map/visited/memory";
import { VisitedLayer } from "@/map/visited/VisitedLayer";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { atom, useAtomValue } from "jotai";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { toast, useSonner } from "sonner";

/** The user has allowed the position, and the map has found one. */
const foundAtom = atom((get) => get(positionAtom) !== null);
const recordingAtom = atom((get) => get(memoryAtom)?.recording ?? false);
const visitedAtom = atom((get) => get(memoryAtom)?.visited);

/** So many names stand in one notice, before it says "and 3 more". */
const NAMES = 2;
const list = new Intl.ListFormat("en-GB");

/**
 * Remembers where I go while the app is open, draws it under the streets, and
 * says once when a place is reached for the first time. All of it stays on this
 * device: see `cells.ts`. Mounted once, for someone who is signed in.
 */
export function Visited() {
  useMemory();
  useGlow();
  useRecorder(useNotice());
  return null;
}

/** "Discovered: Spice market". Returns what to call with the names. */
function useNotice() {
  const { t } = useTranslation("visited");
  const reached = useRef<readonly string[]>([]);
  // It waits for its turn: a notice with "Undo" or "Done" is worth more.
  const say = useCallback(() => {
    const names = reached.current;
    if (names.length === 0 || toast.getToasts().length > 0) return;
    reached.current = [];
    const more = names.length - NAMES;
    const said =
      more > 0 ? [...names.slice(0, NAMES), t("more", { count: more })] : names;
    toast(t("discovered", { place: list.format(said) }));
  }, [t]);
  const { toasts } = useSonner();
  useEffect(say, [say, toasts]);
  return useCallback(
    (names: string[]) => {
      reached.current = [...reached.current, ...names];
      say();
    },
    [say],
  );
}

/** Reads it at the start, and saves it before a phone may end the page. */
function useMemory() {
  useEffect(() => {
    const close = memory.open();
    const save = () => {
      if (document.hidden) void memory.save();
    };
    const leave = () => void memory.save();
    document.addEventListener("visibilitychange", save);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", save);
      window.removeEventListener("pagehide", leave);
      close();
    };
  }, []);
}

/** What each part of the glow lies under: the shore, and the first street. */
export const UNDER = { land: "shore-glow", water: "ferry" } as const;

function useGlow() {
  const map = useAtomValue(mapAtom);
  const visited = useAtomValue(visitedAtom);
  const [layers] = useState(() => ({
    land: new VisitedLayer("land"),
    water: new VisitedLayer("water"),
  }));
  const levels = useMemo(() => visited && new Levels(visited), [visited]);
  useEffect(() => {
    if (!levels) return;
    layers.land.setVisited(levels);
    layers.water.setVisited(levels);
  }, [layers, levels]);

  useEffect(() => {
    if (!map) return;
    // Each look of the map brings its own colour. The layers themselves stay.
    const add = () => {
      const style = map.getStyle();
      if (!style) return;
      const glow = glowOf(style);
      for (const where of ["land", "water"] as const) {
        const layer = layers[where];
        layer.setGlow(glow);
        if (!map.getLayer(layer.id)) map.addLayer(layer, UNDER[where]);
      }
    };
    add();
    map.on("style.load", add);
    return () => {
      map.off("style.load", add);
      if (!map.getStyle()) return; // the map itself is gone
      for (const { id } of Object.values(layers))
        if (map.getLayer(id)) map.removeLayer(id);
    };
  }, [map, layers]);
}

/** Calls back with the names of places that I reach for the first time. */
function useRecorder(onReached: (names: string[]) => void) {
  const found = useAtomValue(foundAtom);
  const recording = useAtomValue(recordingAtom);
  const progress = useRef(START);

  const onFix = useEffectEvent((fix: Fix) => {
    const { state, here } = countPosition(progress.current, fix, Date.now());
    progress.current = state;
    if (!here) return;
    const { visited: fresh } = visit(NOWHERE, memory.remember(here));
    if (fresh.size === 0) return;
    const places = queryClient.getQueryData(queries.places().queryKey) ?? [];
    const names = places
      .filter((place) => isVisited(fresh, place))
      .map(({ name }) => name);
    if (names.length > 0) onReached(names);
  });
  useEffect(() => {
    if (found && recording) return watchFixes((fix) => onFix(fix));
  }, [found, recording]);
}
