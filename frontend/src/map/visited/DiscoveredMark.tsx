import { isVisited } from "@/map/visited/cells";
import { memoryAtom } from "@/map/visited/memory";
import type { Coordinates } from "@/types/place/place";
import { useAtomValue } from "jotai";
import { FootprintsIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

/** A small mark beside the name of a place where I was. */
export function DiscoveredMark({ place }: { place: Coordinates }) {
  const { t } = useTranslation("visited");
  const memory = useAtomValue(memoryAtom);
  if (!memory || !isVisited(memory.visited, place)) return null;
  return (
    <>
      <FootprintsIcon
        aria-hidden
        className="size-3.5 shrink-0 text-ink-faint"
      />
      <span className="sr">{t("mark")}</span>
    </>
  );
}
