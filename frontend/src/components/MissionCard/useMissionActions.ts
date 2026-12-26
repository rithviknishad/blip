import { completedTitleAtom } from "@/atoms/hud";
import { dispatch, type UndoHandle } from "@/commands";
import { unlockedBy } from "@/components/MissionCard/unlocked";
import { deriveWorld, type DerivedWorld } from "@/engine";
import { commandErrorText } from "@/lib/commandErrors";
import { toastWithUndo } from "@/lib/undoToast";
import { queries } from "@/Utils/request/queries";
import type { World, WorldMission } from "@/world/types";
import { useQueryClient } from "@tanstack/react-query";
import { useSetAtom } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

/** The derived status of every mission the card has been given. */
function derivedOf(world: World): DerivedWorld {
  return Object.fromEntries(
    world.missions.map((mission) => [mission.id, mission.derived]),
  );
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
    toastWithUndo(t("mission:started_notice", { title }), result.undo);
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
    setBusy(true);
    const result = await dispatch(
      "complete",
      { mission_id: id },
      { source: "map" },
    );
    setBusy(false);
    if (!result.ok) return failed(result.error, commandErrorText(result.error));

    setCompletedTitle(title);
    // The cache already holds the new event, so the world is worked out again.
    const after = deriveWorld({
      missions: queryClient.getQueryData(queries.missions().queryKey) ?? [],
      places: queryClient.getQueryData(queries.places().queryKey) ?? [],
      events: queryClient.getQueryData(queries.events().queryKey) ?? [],
      now: new Date().toISOString(),
      timezone: world.timezone,
    });
    const [first] = unlockedBy(derivedOf(world), after);
    const unlocked = world.missions.find((item) => item.id === first);
    const undo: UndoHandle | null = result.undo;
    if (unlocked)
      toastWithUndo(t("hud:unlocked", { title: unlocked.title }), undo);
    else toastWithUndo(t("mission:completed_notice", { title }), undo);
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
