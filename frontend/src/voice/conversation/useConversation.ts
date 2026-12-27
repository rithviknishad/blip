import { openOfferAtom } from "@/ai/side-missions/memory";
import type { VoiceState } from "@/components/Voice/state";
import { useIsDocked } from "@/hooks/useMediaQuery";
import { queries } from "@/Utils/request/queries";
import { prepareEars } from "@/voice/conversation/ears";
import { setScreen, talk } from "@/voice/conversation/talk";
import { voiceAtom } from "@/voice/conversation/voiceAtom";
import { useWorld } from "@/world/useWorld";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect } from "react";

/**
 * Gives a conversation the screen it needs, and ends it when the screen or the
 * page goes. `startTalking` begins one.
 */
export function useConversation(): VoiceState {
  const world = useWorld();
  const navigate = useNavigate();
  const docked = useIsDocked();
  const setOffer = useSetAtom(openOfferAtom);
  const hasCard = useRouterState({
    select: ({ location }) => location.pathname.startsWith("/missions/"),
  });
  // `useAiMode` asks for it. This only looks.
  const status = useQuery({ ...queries.aiStatus(), enabled: false });
  const ready = status.data?.stt === "ready";

  useEffect(() => {
    // One large thing at a time, and new markers need the room.
    const makeRoom = () => {
      if (docked) return;
      setOffer(null);
      if (hasCard) void navigate({ to: "/" });
    };
    setScreen({ world, navigate, makeRoom });
  }, [world, navigate, hasCard, docked, setOffer]);
  useEffect(() => () => setScreen(null), []);

  // Loaded before the first tap, which has to open the microphone at once.
  useEffect(() => {
    if (ready) void prepareEars();
  }, [ready]);

  useEffect(() => {
    const onChange = () => {
      if (document.hidden) talk.leave();
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  return useAtomValue(voiceAtom);
}
