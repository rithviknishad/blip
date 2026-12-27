/**
 * How everything outside this folder changes places and missions:
 *
 *     const result = await dispatch("delete_place", { place_id });
 *     if (result.ok) offerUndo(result.undo);
 *
 * Commands proposed by the AI go through `dispatchBatch(commands, { source })`.
 */
import { askInDialog } from "@/atoms/confirm";
import { mapCentreAtom } from "@/atoms/map";
import { createDispatcher } from "@/commands/dispatch";
import { passThroughOutbox } from "@/commands/outbox";
import { withQueue } from "@/commands/outbox/withQueue";
import { deriveWorld } from "@/engine";
import { getDevicePosition } from "@/lib/geolocation";
import { play } from "@/sound/play";
import { soundOf } from "@/sound/soundOf";
import { queryClient } from "@/Utils/request/queryClient";
import { getDefaultStore } from "jotai";

export { directionsUrl } from "@/commands/registry";
export type * from "@/commands/schemas";
export type * from "@/commands/types";
export { CommandError } from "@/commands/types";

function openDirections(url: string) {
  // Safari may block a new tab that opens after a request. Then leave the page.
  const tab = window.open(url, "_blank");
  if (tab) tab.opener = null;
  else window.location.assign(url);
}

export const { dispatch, dispatchBatch } = createDispatcher(
  withQueue({
    queryClient,
    outbox: passThroughOutbox,
    confirm: askInDialog,
    locate: getDevicePosition,
    searchNear: () => getDefaultStore().get(mapCentreAtom),
    openDirections,
    onDone: (batch) => {
      const sound = soundOf(batch);
      if (sound) void play(sound);
    },
    deriveWorld,
    now: () => new Date(),
    newId: () => crypto.randomUUID(),
  }),
);
