import { VoiceOverlay } from "@/components/Voice/VoiceOverlay";
import { useTalkButton } from "@/voice/conversation/pushToTalk";
import { talk } from "@/voice/conversation/talk";
import { useConversation } from "@/voice/conversation/useConversation";

/** Talking to Blip. The last part of `.bottom`, while the map can be seen. */
export function Conversation() {
  const state = useConversation();
  const mic = useTalkButton();
  return (
    <VoiceOverlay
      state={state}
      mic={mic}
      onSend={talk.send}
      onCancel={talk.cancel}
      onAnswer={talk.choose}
      onRetry={talk.retry}
      onTypeInstead={talk.close}
      onInterrupt={talk.interrupt}
      onClose={talk.close}
    />
  );
}
