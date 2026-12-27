import { squareKilometres } from "@/map/visited/cells";
import { memoryAtom, type Memory } from "@/map/visited/memory";
import { sizeText } from "@/map/visited/size";
import { Link } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { ChevronRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

/** "3.2 km² discovered", or that there is nothing yet. Null while it is read. */
export function useSizeLine(memory: Memory | null) {
  const { t } = useTranslation("visited");
  if (!memory) return null;
  if (memory.broken) return t("broken");
  if (memory.visited.size === 0) return t("nothing");
  return t("size", { size: sizeText(squareKilometres(memory.visited)) });
}

/** The way from the settings to the page. */
export function VisitedRow() {
  const { t } = useTranslation("visited");
  const line = useSizeLine(useAtomValue(memoryAtom));
  return (
    <Link
      to="/settings/visited"
      className="flex min-h-(--tap) items-center justify-between gap-4 rounded-md focus-ring"
    >
      <span className="grid min-w-0 gap-0.5">
        <span className="font-medium">{t("title")}</span>
        {line && <span className="text-sm text-ink-soft">{line}</span>}
      </span>
      <ChevronRightIcon
        aria-hidden
        className="size-4.5 shrink-0 text-ink-faint"
      />
    </Link>
  );
}
