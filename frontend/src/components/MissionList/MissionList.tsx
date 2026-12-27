import { hiddenKindsAtom } from "@/atoms/hud";
import { LoadFailed } from "@/components/Common/LoadFailed";
import { MissionIcon } from "@/components/Common/MissionIcon";
import {
  statusLine,
  type StatusLine,
} from "@/components/MissionCard/statusLine";
import { groupMissions } from "@/components/MissionList/groups";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { distanceText } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useDistanceTo } from "@/map/route/wayAtom";
import { queries } from "@/Utils/request/queries";
import type { WorldMission } from "@/world/types";
import { useWorld } from "@/world/useWorld";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";

export interface MissionListProps {
  /** The mission that is open, or null. */
  selectedId: string | null;
}

/** The groups and rows, for the sheet and for the desktop board. Packet 1G. */
export function MissionList({ selectedId }: MissionListProps) {
  const { t } = useTranslation(["mission", "hud"]);
  const world = useWorld();
  const hiddenKinds = useAtomValue(hiddenKindsAtom);
  const queryClient = useQueryClient();
  const retrying = useIsFetching() > 0;

  if (world.failed)
    return (
      <LoadFailed
        text={t("list_failed")}
        retrying={retrying}
        onRetry={() =>
          void Promise.all(
            [
              queries.missions(),
              queries.places(),
              queries.events(),
              queries.me(),
            ].map(({ queryKey }) =>
              queryClient.invalidateQueries({ queryKey }),
            ),
          )
        }
      />
    );
  if (!world.ready) return <LoadingRows />;
  if (world.missions.length === 0)
    return (
      <EmptyState title={t("hud:empty_title")} text={t("hud:empty_body")} />
    );

  const groups = groupMissions(world, hiddenKinds);
  if (groups.length === 0)
    return <EmptyState text={t("list_filtered_empty")} />;

  return groups.map(({ key, missions }) => (
    <section key={key} aria-labelledby={`group-${key}`}>
      <h2 id={`group-${key}`} className="group">
        {t(key)}
      </h2>
      <ul>
        {missions.map((mission) => (
          <li key={mission.id}>
            <MissionRow
              mission={mission}
              line={statusLine(mission, world)}
              selected={mission.id === selectedId}
            />
          </li>
        ))}
      </ul>
    </section>
  ));
}

/** One row. The list works out the status line, so a row needs no world. */
function MissionRow({
  mission,
  line,
  selected,
}: {
  mission: WorldMission;
  line: StatusLine;
  selected: boolean;
}) {
  const { t } = useTranslation("mission");
  const distance = useDistanceTo()(mission.place_read, mission.distance_m);
  return (
    <Link
      to="/missions/$missionId"
      params={{ missionId: mission.id }}
      aria-current={selected ? "page" : undefined}
      className={cn("row focus-ring active:bg-hud-press", selected && "on")}
    >
      <MissionIcon
        kind={mission.kind}
        status={mission.derived.status}
        title={mission.title}
      />
      <span className="g">
        <span className="n">{mission.title}</span>
        <span className="s">{t(line.key, line.values)}</span>
      </span>
      {distance !== null && <span className="d">{distanceText(distance)}</span>}
    </Link>
  );
}

function LoadingRows() {
  return (
    <div aria-busy>
      {[1, 2, 3, 4, 5, 6].map((row) => (
        <div key={row} className="row">
          <Skeleton className="size-8 rounded-md" />
          <span className="g">
            <Skeleton className="h-4.5 w-3/5" />
            <Skeleton className="mt-2 h-3.5 w-2/5" />
          </span>
        </div>
      ))}
    </div>
  );
}
