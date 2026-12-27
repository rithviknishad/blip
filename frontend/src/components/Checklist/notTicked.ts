import { shownItems } from "@/engine/checklist";
import type { World, WorldMission } from "@/world/types";
import i18n from "i18next";

/** So many are named. Of the others, the notice says how many there are. */
const NAMED = 3;

/** What is still open before a mission starts: of its list, and its chapter's. */
export function openItems(mission: WorldMission, world: World): string[] {
  const today = world.local_now.slice(0, 10);
  const chapter = world.chapters.find(({ id }) => id === mission.chapter);
  return [
    ...shownItems(mission, mission.derived, today),
    ...(chapter ? shownItems(chapter, null, today) : []),
  ]
    .filter(({ ticked }) => !ticked)
    .map(({ text }) => text);
}

/** "Not ticked: Scissors, Step ladder", or null when nothing is. */
export function notTickedText(mission: WorldMission, world: World) {
  const items = openItems(mission, world);
  if (items.length === 0) return null;
  const named = items.slice(0, NAMED).join(", ");
  const count = items.length - NAMED;
  return count > 0
    ? i18n.t("chapter:not_ticked_more", { items: named, count })
    : i18n.t("chapter:not_ticked", { items: named });
}

/**
 * What the notice says when a mission starts. It reminds, and holds nothing back. The
 * list comes early, because a small screen cuts off what is long.
 */
export function startedText(mission: WorldMission, world: World) {
  const open = notTickedText(mission, world);
  return open
    ? `${i18n.t("chapter:started")}. ${open}`
    : i18n.t("mission:started_notice", { title: mission.title });
}
