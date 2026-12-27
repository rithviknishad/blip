import { summaryOf } from "@/components/Chapter/summary";
import { distanceText } from "@/lib/format";
import { useCompletions } from "@/progress/useProgress";
import type { World, WorldChapter } from "@/world/types";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** What a finished chapter came to, in a few large numbers. */
export function ChapterSummary({
  chapter,
  world,
}: {
  chapter: WorldChapter;
  world: World;
}) {
  const { t } = useTranslation("chapter");
  const completions = useCompletions();
  if (!completions) return null;
  const { must, optional, places, distance_m, points, skipped, open } =
    summaryOf(chapter, world.missions, completions);

  return (
    <div className="grid gap-3">
      <dl className="grid grid-cols-2 gap-x-4 border-t border-hud-line">
        <Figure name={t("summary_done")}>
          {t("of", { count: must.done, total: must.total })}
        </Figure>
        {optional.total > 0 && (
          <Figure name={t("summary_optional")}>
            {t("of", { count: optional.done, total: optional.total })}
          </Figure>
        )}
        {places > 0 && <Figure name={t("summary_places")}>{places}</Figure>}
        {distance_m > 0 && (
          <Figure name={t("summary_distance")}>
            {distanceText(distance_m)}
          </Figure>
        )}
        <Figure name={t("summary_points")}>{points}</Figure>
      </dl>
      {skipped.length + open.length > 0 && (
        <div className="grid gap-1 border-t border-hud-line pt-3 text-sm wrap-anywhere text-ink-soft">
          {skipped.length > 0 && (
            <p>{t("summary_skipped", { titles: skipped.join(", ") })}</p>
          )}
          {open.length > 0 && (
            <p>{t("summary_open", { titles: open.join(", ") })}</p>
          )}
        </div>
      )}
    </div>
  );
}

function Figure({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex flex-col-reverse py-2.5">
      <dt className="text-sm text-ink-soft">{name}</dt>
      <dd className="m-0 font-display text-xl leading-none font-bold tabular-nums">
        {children}
      </dd>
    </div>
  );
}
