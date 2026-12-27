import { LinkRow } from "@/components/Settings/rows";
import { squareKilometres } from "@/map/visited/cells";
import { memoryAtom, type Memory } from "@/map/visited/memory";
import { sizeText } from "@/map/visited/size";
import { useAtomValue } from "jotai";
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
  return <LinkRow to="/settings/visited" name={t("title")} hint={line} />;
}
