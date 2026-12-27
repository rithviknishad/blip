import { showOnMapAtom } from "@/atoms/hud";
import { mapInsetsAtom, type MapInsets } from "@/atoms/map";
import { frameMap, mapAtom } from "@/map/mapAtom";
import { MapMarker } from "@/map/markers/MapMarker";
import { MissionMarker } from "@/map/markers/MissionMarker";
import { changes, drawn, shifts } from "@/map/markers/layout";
import type { Coordinates } from "@/types/place/place";
import type { WorldMission } from "@/world/types";
import { useAtom, useAtomValue } from "jotai";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useMemo, useRef, useState } from "react";

export interface MissionMarkersProps {
  /** What to draw. Hidden kinds are already left out. */
  missions: readonly WorldMission[];
  /** IDs of those that step back for the chapter in focus. */
  background?: ReadonlySet<string>;
  selectedId: string | null;
  onSelect: (missionId: string) => void;
}

/** Room around missions when the map frames several of them. Pixels. */
const FRAME_PADDING_PX = 80;
/** The room used when the map cannot frame the places with the larger one. */
const FRAME_PADDING_SMALL_PX = 24;
const FRAME_FLIGHT_MS = 900;
/** How long a request waits for a mission that is not in the list. */
const WAIT_FOR_MISSION_MS = 5000;

const prefersStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Counts {
  landed: number;
  unlocked: number;
}
const NONE: Counts = { landed: 0, unlocked: 0 };
const NOBODY: ReadonlySet<string> = new Set();

/** Every mission with a place, on the live map. Packet 1B. */
export function MissionMarkers({
  missions,
  background = NOBODY,
  selectedId,
  onSelect,
}: MissionMarkersProps) {
  const map = useAtomValue(mapAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const [showOnMap, setShowOnMap] = useAtom(showOnMapAtom);

  const visible = useMemo(
    () => drawn(missions, selectedId, background),
    [missions, selectedId, background],
  );
  const offsets = useMemo(() => shifts(visible), [visible]);

  // Changes are found between two draws that leave the selection out, so that
  // selecting a dormant mission does not look like something that landed.
  const base = useMemo(() => drawn(missions, null), [missions]);
  const previous = useRef<WorldMission[] | null>(null);
  const [counts, setCounts] = useState<ReadonlyMap<string, Counts>>(
    () => new Map(),
  );
  useEffect(() => {
    const found = changes(previous.current, base);
    previous.current = base;
    if (!found.landed.length && !found.unlocked.length) return;
    setCounts((before) => {
      const next = new Map(before);
      const bump = (id: string, key: keyof Counts) => {
        const current = next.get(id) ?? NONE;
        next.set(id, { ...current, [key]: current[key] + 1 });
      };
      found.landed.forEach((id) => bump(id, "landed"));
      found.unlocked.forEach((id) => bump(id, "unlocked"));
      return next;
    });
  }, [base]);

  // Fly to the selected mission. It is framed again when the insets change,
  // unless the user has dragged the map since it was selected.
  const framed = useRef<{ id: string; insets: MapInsets } | null>(null);
  const dragged = useRef(false);
  useEffect(() => {
    if (!map) return;
    const onDrag = () => {
      dragged.current = true;
    };
    map.on("dragstart", onDrag);
    return () => {
      map.off("dragstart", onDrag);
    };
  }, [map]);
  useEffect(() => {
    if (!map || !selectedId) {
      framed.current = null;
      return;
    }
    const place = missions.find(({ id }) => id === selectedId)?.place_read;
    if (!place) {
      // Selecting this again later must fly, so forget the last one.
      framed.current = null;
      return;
    }
    const last = framed.current;
    if (last?.id === selectedId && last.insets === insets) return;
    if (last?.id !== selectedId) dragged.current = false;
    framed.current = { id: selectedId, insets };
    if (!dragged.current) frameMap(map, insets, place);
  }, [map, selectedId, missions, insets]);

  // Fly to the missions that were asked for, drawn or not. A mission that is
  // not in the list yet is waited for, for at most WAIT_FOR_MISSION_MS.
  const [expired, setExpired] = useState<readonly string[] | null>(null);
  useEffect(() => {
    if (!showOnMap) return;
    const timer = window.setTimeout(
      () => setExpired(showOnMap),
      WAIT_FOR_MISSION_MS,
    );
    return () => window.clearTimeout(timer);
  }, [showOnMap]);
  useEffect(() => {
    if (!map || !showOnMap) return;
    const known = new Set(missions.map(({ id }) => id));
    const late = expired === showOnMap;
    if (!late && showOnMap.some((id) => !known.has(id))) return;

    const places = missions.flatMap((mission) =>
      showOnMap.includes(mission.id) && mission.place_read
        ? [mission.place_read]
        : [],
    );
    if (places.length === 1) {
      frameMap(map, insets, places[0]);
    } else if (places.length > 1) {
      fitTo(map, insets, places);
    }
    setShowOnMap(null);
  }, [map, showOnMap, expired, missions, insets, setShowOnMap]);

  if (!map) return null;
  return (
    <>
      {visible.flatMap((mission, order) => {
        const place = mission.place_read;
        if (!place) return [];
        const count = counts.get(mission.id) ?? NONE;
        return [
          <MapMarker
            key={mission.id}
            map={map}
            position={place}
            anchor="center"
            offset={[offsets.get(mission.id) ?? 0, 0]}
            order={order}
          >
            <MissionMarker
              mission={mission}
              selected={mission.id === selectedId}
              back={background.has(mission.id)}
              landed={count.landed}
              unlocked={count.unlocked}
              onSelect={onSelect}
            />
          </MapMarker>,
        ];
      })}
    </>
  );
}

/**
 * Frames the given places. The map's own padding is set to the panels first,
 * so that the padding of the bounds is added on top of them, not on top of
 * the padding the map already has.
 */
export function fitTo(
  map: MapLibreMap,
  insets: MapInsets,
  places: readonly Coordinates[],
) {
  const lngs = places.map(({ longitude }) => longitude);
  const lats = places.map(({ latitude }) => latitude);
  const bounds: [[number, number], [number, number]] = [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
  map.setPadding({ top: 0, right: 0, ...insets });
  const fits = map.cameraForBounds(bounds, {
    padding: FRAME_PADDING_PX,
    maxZoom: 16,
  });
  map.fitBounds(bounds, {
    padding: fits ? FRAME_PADDING_PX : FRAME_PADDING_SMALL_PX,
    maxZoom: 16,
    duration: prefersStill() ? 0 : FRAME_FLIGHT_MS,
  });
}
