import { VoiceOverlay } from "@/components/Voice/VoiceOverlay";
import { startTalking, talk } from "@/voice/conversation/talk";
import { useConversation } from "@/voice/conversation/useConversation";

/** Talking to Blip. The last part of `.bottom`, while the map can be seen. */
export function Conversation() {
  const state = useConversation();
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
