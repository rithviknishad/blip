import { cn } from "@/lib/utils";
import type { WorldChapter } from "@/world/types";
import { useTranslation } from "react-i18next";

/** "1 of 3 done": of what must be done. Without that, of what is optional. */
export function useProgressText() {
  const { t } = useTranslation("chapter");
  return ({ derived: { must, optional } }: WorldChapter) => {
    const { settled, total } = must.total > 0 ? must : optional;
    return total > 0 ? t("progress", { settled, total }) : t("progress_none");
  };
}

/** How far a chapter is, as a line. Its words stand next to it. */
export function ProgressBar({
  chapter: {
    derived: { must },
  },
  className,
}: {
  chapter: WorldChapter;
  className?: string;
}) {
  if (must.total === 0) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "block h-1 overflow-hidden rounded-full bg-hud-press",
        className,
      )}
    >
      <span
        className="block h-full rounded-full bg-ink-soft transition-[width] duration-(--t-slow)"
        style={{ width: `${(100 * must.settled) / must.total}%` }}
      />
    </span>
  );
}
