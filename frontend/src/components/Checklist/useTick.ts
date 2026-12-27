import { dispatch } from "@/commands";
import type { ShownItem } from "@/engine/checklist";
import { commandErrorText } from "@/lib/commandErrors";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";

/** Whose list it is. */
export type Owner = { mission_id: string } | { chapter_id: string };

/**
 * Ticks at once on the screen, and one after another on the server: two answers that
 * cross each other would show an old list. There is no notice, because a second tap
 * takes a tick back.
 */
export function useTick(owner: Owner, items: readonly ShownItem[]) {
  const [waiting, setWaiting] = useState<ReadonlyMap<string, boolean>>(
    () => new Map(),
  );
  const last = useRef<Promise<unknown>>(Promise.resolve());

  const tick = useCallback(
    (id: string, ticked: boolean) => {
      setWaiting((old) => new Map(old).set(id, ticked));
      last.current = last.current.then(async () => {
        const result = await dispatch(
          "tick_items",
          { ...owner, items: [id], ticked },
          { source: "map" },
        );
        if (!result.ok) toast.error(commandErrorText(result.error));
        setWaiting((old) => {
          // Tapped again since: that tap has its own turn.
          if (old.get(id) !== ticked) return old;
          const next = new Map(old);
          next.delete(id);
          return next;
        });
      });
    },
    [owner],
  );

  const shown = items.map((item) => ({
    ...item,
    ticked: waiting.get(item.id) ?? item.ticked,
  }));
  return { shown, tick };
}
