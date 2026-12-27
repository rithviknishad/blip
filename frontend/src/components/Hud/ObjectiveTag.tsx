import { plainNext } from "@/ai/plainNext";
import { barTextAtom, briefNextAtom } from "@/atoms/hud";
import { BlipMark } from "@/components/Common/BlipMark";
import { MissionIcon } from "@/components/Common/MissionIcon";
import { distanceText, endText, isAnyTimeToday, whenText } from "@/lib/format";
import { bearingBetween } from "@/lib/geo";
import { mapAtom } from "@/map/mapAtom";
import { useDistanceTo } from "@/map/route/wayAtom";
import type { World, WorldMission } from "@/world/types";
import { useWorld } from "@/world/useWorld";
import { Link } from "@tanstack/react-router";
import { useAtomValue, useSetAtom } from "jotai";
import { Navigation2Icon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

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

  let body: ReactNode;
  if (world.failed) {
    body = (
      // The list has the button that tries again.
      <Link to="/missions" className="obj-tag focus-ring">
        <span className="t">{t("mission:list_failed")}</span>
      </Link>
    );
  } else if (!world.ready) {
    body = <div className="obj-tag animate-pulse" aria-hidden />;
  } else if (world.missions.length === 0) {
    body = (
      <>
        <div className="obj-tag">
          <span className="t">{t("empty_title")}</span>
        </div>
        <p className="brief">
          <BlipMark />
          <span>{t("empty_body")}</span>
        </p>
        <button
          type="button"
          className="btn quiet mx-3.5 mb-3.5 focus-ring"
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
        <span className="t">{t("all_clear")}</span>
      </div>
    );
  }

  return body;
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
  const { t } = useTranslation(["hud", "mission"]);
  const { derived, place_read: place } = mission;
  const now = world.local_now;
  const distance = useDistanceTo()(place, mission.distance_m);

  let when: string;
  if (derived.status === "active") when = t("now");
  else if (derived.status === "overdue") when = t("overdue");
  else if (derived.status === "upcoming" && derived.starts_at)
    when = whenText(derived.starts_at, now);
  // The same words as in the list and on the card.
  else if (!derived.ends_at) when = t("mission:status_any_time");
  else if (isAnyTimeToday(derived.ends_at, now))
    when = t("mission:status_any_time_today");
  else when = t("until", { time: endText(derived.ends_at, now) });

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
        className="size-8.5"
      />
      <div className="grow">
        <span className="t">{mission.title}</span>
        <span className="m">
          <b>{when}</b>
          {distance !== null && <span>{distanceText(distance)}</span>}
          {world.position && place && (
            <Navigation2Icon
              aria-hidden
              fill="currentColor"
              className="arrow"
              style={{
                transform: `rotate(${bearingBetween(world.position, place) - bearing}deg)`,
              }}
            />
          )}
        </span>
      </div>
    </Link>
  );
}
