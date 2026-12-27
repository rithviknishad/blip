import type { Sight } from "@/components/Area/sight";
import { cellAt } from "@/map/areas";
import { mapAtom } from "@/map/mapAtom";
import { play } from "@/sound/play";
import type { AreaRead } from "@/types/area/area";
import { useAtomValue } from "jotai";
import { useEffect, useState } from "react";

/** The pill says "unlocked" for so long. */
const SAY_MS = 2600;

/**
 * The moment in which ground on the screen opens. First its streets load, and
 * then the mist breaks up. Null at any other time.
 */
export function useOpening(
  areas: readonly AreaRead[] | undefined,
  sight: Sight | null,
) {
  const map = useAtomValue(mapAtom);
  const [seen, setSeen] = useState(areas);
  const [opened, setOpened] = useState<readonly AreaRead[] | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [failures, setFailures] = useState(0);

  if (areas !== seen) {
    setSeen(areas);
    const inView = new Set(sight?.spots.map(cellAt));
    const wasOnItsWay = new Set(
      seen
        ?.filter(({ state }) => state === "waiting" || state === "cutting")
        .map(({ cell }) => cell),
    );
    const now = areas?.filter(
      ({ cell, state }) =>
        state === "ready" && wasOnItsWay.has(cell) && inView.has(cell),
    );
    const isLost = ({ cell, state }: AreaRead) =>
      state === "failed" && wasOnItsWay.has(cell) && inView.has(cell);
    if (areas?.some(isLost)) setFailures((count) => count + 1);
    if (now?.length) {
      setOpened(now);
      setIsOpen(false);
    }
  }

  // The pill says why. It is heard once, and not each time that I look there.
  useEffect(() => {
    if (failures) void play("wrong");
  }, [failures]);

  useEffect(() => {
    if (!map || !opened) return;
    let gone = false;
    let stop = () => {};
    let timer: ReturnType<typeof setTimeout>;
    const cells = opened.map(({ cell }) => cell);
    void import("@/components/Area/lights").then(({ lightUp }) => {
      if (gone) return;
      stop = lightUp(map, cells, () => {
        setIsOpen(true);
        void play("area");
        timer = setTimeout(() => setOpened(null), SAY_MS);
      });
    });
    return () => {
      gone = true;
      clearTimeout(timer);
      stop();
    };
  }, [map, opened]);

  return opened && { areas: opened, isOpen };
}
