import { hiddenKindsAtom } from "@/atoms/hud";
import { timeText } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { useWorld } from "@/world/useWorld";
import { Link } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import type { CSSProperties } from "react";
import { useTranslation } from "react-i18next";

import { daySlots, nowLeft, trackLeft } from "@/components/Desktop/timeline";

/** The hours the track is marked with, as minutes from midnight. */
const TICKS = [6, 9, 12, 15, 18, 21, 24] as const;

/** "6 AM", which is short enough for a narrow track. */
const hourText = (hour: number, language: string) =>
  new Intl.DateTimeFormat(language, {
    hour: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2026, 0, 1, hour)));

/**
 * Today from left to right, on wide screens. A slot is a mission, and the line
 * is the time now. Packet 1L.
 */
export function DayTimeline() {
  const { t, i18n } = useTranslation("hud");
  const world = useWorld();
  const hiddenKinds = useAtomValue(hiddenKindsAtom);
  const slots = daySlots(world, hiddenKinds);
  const now = nowLeft(world);

  return (
    <section className="today glass" aria-label={t("today")}>
      <div className="track">
        {TICKS.map((hour) => (
          <span
            key={hour}
            className="tick whitespace-nowrap"
            style={{ left: `${trackLeft(hour * 60)}%` }}
          >
            {hourText(hour, i18n.language)}
          </span>
        ))}
        {slots.map((slot) => {
          const mission = world.missions.find(({ id }) => id === slot.id);
          const time = mission?.derived.starts_at
            ? timeText(mission.derived.starts_at.slice(11), i18n.language)
            : "";
          return (
            <Link
              key={slot.id}
              to="/missions/$missionId"
              params={{ missionId: slot.id }}
              title={`${slot.title}, ${time}`}
              className={cn("slot", slot.dim && "dim")}
              style={
                {
                  left: `${slot.left}%`,
                  width: `${slot.width}%`,
                  "--slot": `var(--kind-${slot.kind})`,
                } as CSSProperties
              }
            >
              {slot.title}
            </Link>
          );
        })}
        {now !== null && (
          <span className="now" aria-hidden style={{ left: `${now}%` }} />
        )}
      </div>
    </section>
  );
}
