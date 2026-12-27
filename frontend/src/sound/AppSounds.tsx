import { play, startSounds } from "@/sound/play";
import { useEffect, useRef } from "react";
import { useSonner } from "sonner";

/** Everything about sounds that runs while the app is open. Draws nothing. */
export function AppSounds() {
  useEffect(startSounds, []);
  useErrors();
  return null;
}

/** What went wrong is heard once, with the notice that says so. */
function useErrors() {
  const { toasts } = useSonner();
  const heard = useRef(new Set<string | number>());
  useEffect(() => {
    for (const { id, type } of toasts) {
      if (type !== "error" || heard.current.has(id)) continue;
      heard.current.add(id);
      void play("wrong");
    }
  }, [toasts]);
}
