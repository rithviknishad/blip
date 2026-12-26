import { hiddenKindsAtom } from "@/atoms/hud";
import { useIdle } from "@/components/Hud/useIdle";
import { MissionMarkers } from "@/map/markers/MissionMarkers";
import { NavLayer } from "@/map/nav/NavLayer";
import type { WorldMission } from "@/world/types";
import { useWorld } from "@/world/useWorld";
import { useNavigate, useParams } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useMemo } from "react";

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
  useIdle();

  const visible = useMemo(
    () => world.missions.filter((mission) => !hidden.includes(mission.kind)),
    [world.missions, hidden],
  );
  const target = useMemo(() => activeMission(world.missions), [world.missions]);

  if (!world.ready) return null;
  return (
    <>
      <MissionMarkers
        missions={visible}
        selectedId={selectedId}
        onSelect={(missionId) =>
          void navigate({
            to: "/missions/$missionId",
            params: { missionId },
          })
        }
      />
      <NavLayer target={target} />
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
