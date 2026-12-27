import { MissionIcon } from "@/components/Common/MissionIcon";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { pointsIn } from "@/progress/progress";
import { useProgress } from "@/progress/useProgress";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

/** The kinds, in the order of the legend, with their words. */
const KINDS = [
  { kind: "main", word: "hud:main" },
  { kind: "chore", word: "hud:chores" },
  { kind: "exploration", word: "hud:explore" },
] as const;

/**
 * The level, the way to the next one, and the streak, in one quiet line at the
 * top of the mission list and of the board. A tap says more. Packet 3C.
 */
export function ProgressLine({ className }: { className?: string }) {
  const { t } = useTranslation(["progress", "hud"]);
  const progress = useProgress();
  if (!progress) return null;

  const { level, into_level, streak, best_streak, by_kind } = progress;
  const points = pointsIn(level);
  return (
    <Dialog>
      <DialogTrigger
        className={cn(
          "flex min-h-11 w-full items-center gap-3 rounded-md text-sm text-ink-soft focus-ring hover:text-ink",
          className,
        )}
      >
        <span className="font-medium text-ink">{t("level", { level })}</span>
        <span className="sr">{t("into_level", { into_level, points })}</span>
        <span
          aria-hidden
          className="h-1 flex-1 overflow-hidden rounded-full bg-hud-press"
        >
          <span
            className="block h-full rounded-full bg-ink-soft"
            style={{ width: `${(100 * into_level) / points}%` }}
          />
        </span>
        {streak > 0 && <span>{t("streak", { count: streak })}</span>}
      </DialogTrigger>
      <DialogContent className="max-w-sm">
        <div>
          <DialogTitle>{t("level", { level })}</DialogTitle>
          <DialogDescription>
            {t("to_next", { count: points - into_level, level: level + 1 })}
          </DialogDescription>
        </div>
        <dl>
          <Row label={t("week")}>
            <span className="flex gap-4">
              {KINDS.map(({ kind, word }) => (
                <span key={kind} className="flex items-center gap-1.5">
                  <MissionIcon kind={kind} className="size-[22px]" />
                  <span className="sr">{t(word)}</span> {by_kind[kind]}
                </span>
              ))}
            </span>
          </Row>
          <Row label={t("streak_now")}>{t("days", { count: streak })}</Row>
          <Row label={t("streak_best")}>
            {t("days", { count: best_streak })}
          </Row>
        </dl>
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-4 border-t border-hud-line">
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd className="m-0">{children}</dd>
    </div>
  );
}
