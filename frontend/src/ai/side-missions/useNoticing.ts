import { freeTime } from "@/ai/side-missions/freeTime";
import { mayNotice, memoryAtom, noticingAtom } from "@/ai/side-missions/memory";
import { findOffers, lineFor, showOffers } from "@/ai/side-missions/offers";
import { say } from "@/ai/side-missions/say";
import { hiddenKindsAtom } from "@/atoms/hud";
import { pickingAtom } from "@/atoms/map";
import { directorAtom, useAiMode } from "@/components/Director/useDirector";
import { isTalkingAtom } from "@/voice/conversation/voiceAtom";
import type { World } from "@/world/types";
import { useRouterState } from "@tanstack/react-router";
import { useAtomValue } from "jotai";
import { useEffect, useEffectEvent, useRef } from "react";

/** The map comes first. Blip looks around when nothing has happened for a while. */
const SETTLE_MS = 8_000;
/** After it found nothing. */
const AGAIN_MS = 30 * 60_000;

/**
 * With time enough and nothing to do, Blip offers something by itself: "?" on
 * the map and one line where it always speaks. It never moves the map, and it
 * waits while I do anything else.
 */
export function useNoticing(world: World, hasOffers: boolean) {
  const isOn = useAtomValue(noticingAtom);
  const memory = useAtomValue(memoryAtom);
  const { enabled, answered } = useAiMode();
  const isIdle = useAtomValue(directorAtom).phase === "idle";
  const isTalking = useAtomValue(isTalkingAtom);
  const isPicking = useAtomValue(pickingAtom);
  const hidesThem = useAtomValue(hiddenKindsAtom).includes("exploration");
  const onMap = useRouterState({
    select: ({ location }) => location.pathname === "/",
  });
  const triedAt = useRef(-Infinity);

  const isDue =
    isOn &&
    // The clock ticks when the page is shown again, so this is looked at again.
    !document.hidden &&
    enabled &&
    answered &&
    world.ready &&
    world.position !== null &&
    onMap &&
    isIdle &&
    !isTalking &&
    !isPicking &&
    !hidesThem &&
    !hasOffers &&
    mayNotice(memory, world.local_now) &&
    freeTime(world) !== null;

  const look = useEffectEvent(async (signal: AbortSignal) => {
    const time = freeTime(world);
    if (!time) return;
    const search = { world, time, ai: true, signal };
    const offers = await findOffers(search, { fallback: false });
    // Anything that I did in the meantime comes first, and Blip looks again later.
    if (signal.aborted) return;
    triedAt.current = performance.now();
    if (offers.length === 0) return;
    showOffers(offers, world, { by: "blip" });
    say(lineFor(offers, world));
  });

  useEffect(() => {
    if (!isDue) return;
    const { signal, abort } = stoppable();
    let timer: number;
    const wait = () => {
      const quiet = triedAt.current + AGAIN_MS - performance.now();
      timer = window.setTimeout(
        () => void look(signal).then(() => signal.aborted || wait()),
        Math.max(SETTLE_MS, quiet),
      );
    };
    wait();
    return () => {
      window.clearTimeout(timer);
      abort();
    };
  }, [isDue]);
}

function stoppable() {
  const controller = new AbortController();
  return { signal: controller.signal, abort: () => controller.abort() };
}
