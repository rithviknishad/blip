import { Nearby } from "@/ai/nearby/Nearby";
import { plainNext } from "@/ai/plainNext";
import { planAtom } from "@/ai/replan/confirmPlan";
import { openOfferAtom } from "@/ai/side-missions/memory";
import { SideMissions } from "@/ai/side-missions/SideMissions";
import { hiddenKindsAtom } from "@/atoms/hud";
import { mapInsetsAtom, pickingAtom } from "@/atoms/map";
import { positionAtom } from "@/atoms/position";
import { mapIsTakenAtom } from "@/components/Chapter/moments";
import { openingZoom } from "@/components/Hud/openingZoom";
import { useIdle } from "@/components/Hud/useIdle";
import { isInBackground } from "@/engine";
import { Arrivals } from "@/location/Arrivals";
import { frameMap, mapAtom } from "@/map/mapAtom";
import { MissionMarkers } from "@/map/markers/MissionMarkers";
import { NavLayer } from "@/map/nav/NavLayer";
import { Visited } from "@/map/visited/Visited";
import type { World, WorldMission } from "@/world/types";
import { useWorld } from "@/world/useWorld";
import { useNavigate, useParams, useRouterState } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useEffect, useMemo, useRef } from "react";

/**
 * Connects the world to the markers and the waypoint. Draws nothing until the
 * world has loaded, so that every marker does not drop in at the start.
 */
export function WorldLayer() {
  const world = useWorld();
  const hidden = useAtomValue(hiddenKindsAtom);
  const navigate = useNavigate();
  const selectedId = useParams({
    strict: false,
    select: (params) => params.missionId ?? null,
  });
  const offer = useAtomValue(openOfferAtom);
  const plan = useAtomValue(planAtom);
  useIdle();
  useFlyToMeOnce(world);

  const visible = useMemo(
    () => world.missions.filter((mission) => !hidden.includes(mission.kind)),
    [world.missions, hidden],
  );
  const { focus } = world;
  const today = world.local_now.slice(0, 10);
  const background = useMemo(
    () =>
      new Set(
        visible
          .filter((mission) =>
            isInBackground(mission, focus?.id ?? null, today),
          )
          .map(({ id }) => id),
      ),
    [visible, focus?.id, today],
  );
  const target = useMemo(() => activeMission(world.missions), [world.missions]);

  if (!world.ready) return null;
  return (
    <>
      <MissionMarkers
        missions={visible}
        background={background}
        selectedId={selectedId}
        onSelect={(missionId) =>
          void navigate({
            to: "/missions/$missionId",
            params: { missionId },
          })
        }
      />
      <SideMissions />
      <Nearby />
      <NavLayer target={target} hasCard={!!(selectedId ?? offer ?? plan)} />
      <Arrivals />
      <Visited />
    </>
  );
}

/** The active mission that started last, or null. */
function activeMission(missions: readonly WorldMission[]) {
  let latest: WorldMission | null = null;
  for (const mission of missions) {
    if (mission.derived.status !== "active") continue;
    const start = mission.derived.starts_at ?? "";
    if (!latest || start > (latest.derived.starts_at ?? "")) latest = mission;
  }
  return latest;
}

/** The page of one mission or place has moved the map to it already. */
const FRAMED_BY_ANOTHER = /^\/(missions|places)\/[0-9a-f-]{36}/;

/**
 * The map flies to the user once, when the first position arrives after the
 * app opens, as far out as the next mission needs. Under a list or a form it
 * waits until the map is back. It stays away when the user has moved the map,
 * when a chapter has begun, or when the app opened at one mission or place. Later positions never fly it.
 */
function useFlyToMeOnce(world: World) {
  const map = useAtomValue(mapAtom);
  const position = useAtomValue(positionAtom);
  const insets = useAtomValue(mapInsetsAtom);
  const picking = useAtomValue(pickingAtom);
  const isTaken = useAtomValue(mapIsTakenAtom);
  const path = useRouterState({ select: (state) => state.location.pathname });
  const decided = useRef(false);
  const moved = useRef(false);

  useEffect(() => {
    if (!map) return;
    // Fingers, wheel and keys have an original event; the app's flights do not.
    const onMove = (event: { originalEvent?: Event }) => {
      if (event.originalEvent) moved.current = true;
    };
    map.on("movestart", onMove);
    return () => {
      map.off("movestart", onMove);
    };
  }, [map]);

  useEffect(() => {
    // The missions decide the zoom, so wait for them, or for their failure.
    const known = world.ready || world.failed;
    if (decided.current || !map || !position || !known) return;
    // Another screen covers the map: decide when the map is back.
    const framed = FRAMED_BY_ANOTHER.test(path);
    if (path !== "/" && !framed) return;
    decided.current = true;
    if (framed || picking || isTaken || moved.current) return;
    const { clientWidth, clientHeight } = map.getContainer();
    const zoom = openingZoom(
      plainNext(world)?.distance_m ?? null,
      position.latitude,
      Math.min(clientWidth, clientHeight),
    );
    frameMap(map, insets, position, { zoom });
  }, [map, position, insets, picking, isTaken, path, world]);
}
