import { VoiceOverlay } from "@/components/Voice/VoiceOverlay";
import "@/voice/conversation/conversation.css";
import { startTalking, talk } from "@/voice/conversation/talk";
import { useConversation } from "@/voice/conversation/useConversation";
import { useEffect } from "react";

/** Talking to Blip. The last part of `.bottom`, while the map can be seen. */
export function Conversation() {
  const state = useConversation();
  useHeight(state.type !== "closed");
  return (
    <VoiceOverlay
      state={state}
      onSendNow={talk.sendNow}
      onStop={talk.close}
      onAnswer={talk.choose}
      onRetry={startTalking}
      onTypeInstead={talk.close}
      onInterrupt={talk.interrupt}
      onClose={talk.close}
    />
  );
}

/** Tells the notices how high the panel is, in `--voice`. */
function useHeight(open: boolean) {
  useEffect(() => {
    const panel = document.querySelector<HTMLElement>(".voice");
    if (!open || !panel) return;
    const { style } = document.documentElement;
    const observer = new ResizeObserver(() =>
      style.setProperty("--voice", `${panel.offsetHeight}px`),
    );
    observer.observe(panel);
    return () => {
      observer.disconnect();
      style.removeProperty("--voice");
    };
  }, [open]);
}
