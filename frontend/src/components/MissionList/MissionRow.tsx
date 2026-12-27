import { MissionIcon } from "@/components/Common/MissionIcon";
import type { StatusLine } from "@/components/MissionCard/statusLine";
import { distanceText } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useDistanceTo } from "@/map/route/wayAtom";
import type { WorldMission } from "@/world/types";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

/** One mission in a list. The list works out the status line, so a row needs no world. */
export function MissionRow({
  mission,
  line,
  selected = false,
  planned,
}: {
  mission: WorldMission;
  line: StatusLine;
  selected?: boolean;
  /**
   * In a plan by days, the time stands at the end, where the distance is else. What is
   * still to come then says where it is, because the list has said when.
   */
  planned?: { time: string | null };
}) {
  const { t } = useTranslation(["mission", "chapter"]);
  const distance = useDistanceTo()(mission.place_read, mission.distance_m);
  const away = distance === null ? null : distanceText(distance);
  const end = planned ? planned.time : away;
  const isToCome = ["upcoming", "dormant"].includes(mission.derived.status);
  const status =
    planned && isToCome
      ? (mission.place_read?.name ?? t("mission:anywhere"))
      : t(`mission:${line.key}`, line.values);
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
        <span className="s">
          {mission.chapter && mission.optional
            ? `${t("chapter:optional")}. ${status}`
            : status}
        </span>
      </span>
      {end && <span className="d">{end}</span>}
    </Link>
  );
}
