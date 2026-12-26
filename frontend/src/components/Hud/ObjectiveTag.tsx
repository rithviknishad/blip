import { plainNext } from "@/ai/plainNext";
import { barTextAtom, briefNextAtom } from "@/atoms/hud";
import { MissionIcon } from "@/components/Common/MissionIcon";
import { distanceText, endText, whenText } from "@/lib/format";
import { bearingBetween } from "@/lib/geo";
import { cn } from "@/lib/utils";
import { mapAtom } from "@/map/mapAtom";
import type { World, WorldMission } from "@/world/types";
import { useWorld } from "@/world/useWorld";
import { Link } from "@tanstack/react-router";
import { useAtomValue, useSetAtom } from "jotai";
import { ListIcon, Navigation2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

/** Titles longer than this many characters step down to a smaller size. */
const LONG_TITLE = 21;
/** A brief's pick is shown only while it can still be done. */
const SHOWN_STATUSES = ["active", "overdue", "available", "upcoming"];

/**
 * The one current objective, in the top area: the mission from the brief, or
 * else from the plain rules, with its time, its distance and an arrow.
 */
export function ObjectiveTag() {
  const { t } = useTranslation(["hud", "mission"]);
  const world = useWorld();
  const briefNext = useAtomValue(briefNextAtom);
  const setBarText = useSetAtom(barTextAtom);
  const map = useAtomValue(mapAtom);
  const [bearing, setBearing] = useState(0);

  useEffect(() => {
    if (!map) return;
    const turn = () => setBearing(map.getBearing());
    turn();
    map.on("rotate", turn);
    return () => {
      map.off("rotate", turn);
    };
  }, [map]);

  let body;
  if (world.failed) {
    body = (
      <div className="obj-tag">
        <span className="t disp">{t("mission:list_failed")}</span>
      </div>
    );
  } else if (!world.ready) {
    body = <div className="obj-tag min-h-14 animate-pulse" aria-hidden />;
  } else if (world.missions.length === 0) {
    body = (
      <>
        <div className="obj-tag">
          <span className="t disp">{t("empty_title")}</span>
        </div>
        <p className="brief glass">{t("empty_body")}</p>
        <button
          type="button"
          className="glass mt-2 min-h-12 rounded-md px-4 focus-ring"
          onClick={() => setBarText(t("empty_example"))}
        >
          {t("empty_example")}
        </button>
      </>
    );
  } else {
    const briefed = world.missions.find(
      (mission) =>
        mission.id === briefNext &&
        SHOWN_STATUSES.includes(mission.derived.status),
    );
    const next = briefed ?? plainNext(world);
    body = next ? (
      <ObjectiveLink mission={next} world={world} bearing={bearing} />
    ) : (
      <div className="obj-tag">
        <span className="t disp">{t("all_clear")}</span>
      </div>
    );
  }

  return (
    <aside className="flex min-w-0 flex-1 items-start gap-2.5">
      <div className="objective">{body}</div>
      <PhoneListLink />
    </aside>
  );
}

function ObjectiveLink({
  mission,
  world,
  bearing,
}: {
  mission: WorldMission;
  world: World;
  bearing: number;
}) {
  const { t } = useTranslation("hud");
  const { derived, place_read: place } = mission;
  const now = world.local_now;

  let when: string;
  if (derived.status === "active") when = t("now");
  else if (derived.status === "overdue") when = t("overdue");
  else if (derived.status === "upcoming" && derived.starts_at)
    when = whenText(derived.starts_at, now);
  else if (derived.ends_at)
    when = t("until", { time: endText(derived.ends_at, now) });
  else when = t("open");

  return (
    <Link
      to="/missions/$missionId"
      params={{ missionId: mission.id }}
      className="obj-tag focus-ring"
    >
      <MissionIcon
        kind={mission.kind}
        status={derived.status}
        title={mission.title}
        className="size-10.5"
      />
      <div className="grow">
        <span
          className={cn("t disp", mission.title.length > LONG_TITLE && "long")}
        >
          {mission.title}
        </span>
        <span className="m">
          <span>{when}</span>
          {mission.distance_m !== null && (
            <b>{distanceText(mission.distance_m)}</b>
          )}
        </span>
      </div>
      {world.position && place && (
        <Navigation2Icon
          aria-hidden
          className="arrow"
          style={{
            transform: `rotate(${bearingBetween(world.position, place) - bearing}deg)`,
          }}
        />
      )}
    </Link>
  );
}

/** On phones, the way from the objective to the list of missions. */
function PhoneListLink() {
  const { t } = useTranslation("hud");
  return (
    <Link
      to="/missions"
      aria-label={t("all_missions")}
      title={t("all_missions")}
      className="ib glass phone-only focus-ring"
    >
      <ListIcon aria-hidden />
    </Link>
  );
}
