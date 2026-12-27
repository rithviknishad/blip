import { completedTitleAtom } from "@/atoms/hud";
import { dispatch } from "@/commands";
import { startedText } from "@/components/Checklist/notTicked";
import { unlockedByCompletion } from "@/components/MissionCard/unlocked";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import type { ChapterRead } from "@/types/chapter/chapter";
import type { ChecklistItem } from "@/types/checklist";
import type { EventRead } from "@/types/event/event";
import type { MissionRead } from "@/types/mission/mission";
import type { PlaceRead } from "@/types/place/place";
import { queries } from "@/Utils/request/queries";
import type { World, WorldMission } from "@/world/types";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

/** What the cache holds now: the lists the engine works from. */
function cached(queryClient: QueryClient) {
  return {
    missions:
      queryClient.getQueryData<MissionRead[]>(queries.missions().queryKey) ??
      [],
    places:
      queryClient.getQueryData<PlaceRead[]>(queries.places().queryKey) ?? [],
    events:
      queryClient.getQueryData<EventRead[]>(queries.events().queryKey) ?? [],
    chapters:
      queryClient.getQueryData<ChapterRead[]>(queries.chapters().queryKey) ??
      [],
  };
}

/** The same thing with the list as it is now: a tick may have landed since. */
function withListOf<Owner extends { id: string; checklist: ChecklistItem[] }>(
  owner: Owner,
  saved: readonly { id: string; checklist?: ChecklistItem[] }[],
): Owner {
  const now = saved.find(({ id }) => id === owner.id);
  // One that was saved before there were lists has none.
  return now?.checklist ? { ...owner, checklist: now.checklist } : owner;
}

/**
 * What the four actions of the card do. Each one goes through `dispatch`, so
 * the yes, the undo and the cache are handled there. Each resolves to whether
 * the command worked.
 */
export function useMissionActions(mission: WorldMission, world: World) {
  const { t } = useTranslation(["mission", "hud"]);
  const queryClient = useQueryClient();
  const setCompletedTitle = useSetAtom(completedTitleAtom);
  const [busy, setBusy] = useState(false);
  const { id, title } = mission;

  /** Says why a command did not work. A "no" from the user is silent. */
  function failed(error: { code: string }, message: string) {
    if (error.code !== "declined") toast.error(message);
    return false;
  }

  async function start(): Promise<boolean> {
    setBusy(true);
    // Starting a mission also opens its directions, in the command.
    const result = await dispatch(
      "start_navigation",
      { mission_id: id },
      { source: "map" },
    );
    setBusy(false);
    if (!result.ok) return failed(result.error, commandErrorText(result.error));
    const { missions, chapters } = cached(queryClient);
    const text = startedText(withListOf(mission, missions), {
      ...world,
      chapters: world.chapters.map((one) => withListOf(one, chapters)),
    });
    toastWithUndo(text, result.undo);
    return true;
  }

  async function skip(): Promise<boolean> {
    setBusy(true);
    const result = await dispatch(
      "skip",
      { mission_id: id },
      { source: "map" },
    );
    setBusy(false);
    if (!result.ok) return failed(result.error, commandErrorText(result.error));
    toastWithUndo(t("mission:skipped_notice", { title }), result.undo);
    return true;
  }

  async function complete(): Promise<boolean> {
    // The cache as it is before the command: its events lack the new one.
    const before = cached(queryClient);
    setBusy(true);
    const result = await dispatch(
      "complete",
      { mission_id: id },
      { source: "map" },
    );
    setBusy(false);
    if (!result.ok) return failed(result.error, commandErrorText(result.error));

    setCompletedTitle(title);
    // The same instant for both worlds, after the new event is in the cache.
    const now = new Date().toISOString();
    const after = cached(queryClient);
    const [first] = unlockedByCompletion({
      missions: after.missions,
      places: after.places,
      eventsBefore: before.events,
      eventsAfter: after.events,
      timezone: world.timezone,
      now,
    });
    const unlocked = after.missions.find((item) => item.id === first);
    if (unlocked)
      toastWithUndo(t("hud:unlocked", { title: unlocked.title }), result.undo);
    else toastWithUndo(t("mission:completed_notice", { title }), result.undo);
    return true;
  }

  async function remove(): Promise<boolean> {
    setBusy(true);
    // Deleting always asks first, inside `dispatch`.
    const result = await dispatch(
      "delete_mission",
      { mission_id: id },
      { source: "map" },
    );
    setBusy(false);
    if (!result.ok) return failed(result.error, commandErrorText(result.error));
    toastWithUndo(t("mission:deleted", { title }), result.undo);
    return true;
  }

  return { start, complete, skip, remove, busy };
}
