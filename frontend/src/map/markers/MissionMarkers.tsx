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
  selectedId: string | null;
  onSelect: (missionId: string) => void;
}

/** Room around missions when the map frames several of them. Pixels. */
const FRAME_PADDING_PX = 80;

const prefersStill = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Every mission with a place, on the live map. Packet 1B. */
export function MissionMarkers({
  missions,
  selectedId,
  onSelect,
}: MissionMarkersProps) {
  const map = useAtomValue(mapAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const [showOnMap, setShowOnMap] = useAtom(showOnMapAtom);

  const visible = useMemo(
    () => drawn(missions, selectedId),
    [missions, selectedId],
  );
  const offsets = useMemo(() => shifts(visible), [visible]);

  // Changes are found between two draws that leave the selection out, so that
  // selecting a dormant mission does not look like something that landed.
  const base = useMemo(() => drawn(missions, null), [missions]);
  const previous = useRef<WorldMission[] | null>(null);
  const [change, setChange] = useState<{
    landed: string[];
    unlocked: string[];
  }>({ landed: [], unlocked: [] });
  useEffect(() => {
    const found = changes(previous.current, base);
    previous.current = base;
    if (found.landed.length || found.unlocked.length) setChange(found);
  }, [base]);

  // Fly to the selected mission, once for each selection.
  const framed = useRef<string | null>(null);
  useEffect(() => {
    if (!selectedId) framed.current = null;
    if (!map || !selectedId || selectedId === framed.current) return;
    const place = missions.find(({ id }) => id === selectedId)?.place_read;
    if (!place) return;
    framed.current = selectedId;
    frameMap(map, insets, place);
  }, [map, selectedId, missions, insets]);

  // Fly to the missions that were asked for. Those that are not drawn yet
  // wait in the atom, except missions with no place, which never will be.
  useEffect(() => {
    if (!map || !showOnMap) return;
    const drawnIds = new Set(visible.map(({ id }) => id));
    const placeless = new Set(
      missions.filter(({ place_read }) => !place_read).map(({ id }) => id),
    );
    if (showOnMap.some((id) => !drawnIds.has(id) && !placeless.has(id))) return;

    const places = visible.flatMap((mission) =>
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
  }, [map, showOnMap, visible, missions, insets, setShowOnMap]);

  if (!map) return null;
  return (
    <>
      {visible.flatMap((mission) => {
        const place = mission.place_read;
        if (!place) return [];
        return [
          <MapMarker
            key={mission.id}
            map={map}
            position={place}
            anchor="center"
            offset={[offsets.get(mission.id) ?? 0, 0]}
          >
            <MissionMarker
              mission={mission}
              selected={mission.id === selectedId}
              landed={change.landed.includes(mission.id)}
              unlocked={change.unlocked.includes(mission.id)}
              onSelect={onSelect}
            />
          </MapMarker>,
        ];
      })}
    </>
  );
}

/** Frames the given places, with room around them and the panels. */
function fitTo(
  map: MapLibreMap,
  insets: MapInsets,
  places: readonly Coordinates[],
) {
  const lngs = places.map(({ longitude }) => longitude);
  const lats = places.map(({ latitude }) => latitude);
  map.fitBounds(
    [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ],
    {
      padding: {
        top: FRAME_PADDING_PX,
        right: FRAME_PADDING_PX,
        bottom: insets.bottom + FRAME_PADDING_PX,
        left: insets.left + FRAME_PADDING_PX,
      },
      maxZoom: 16,
      ...(prefersStill() && { duration: 0 }),
    },
  );
}
