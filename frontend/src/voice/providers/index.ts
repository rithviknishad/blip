import voiceApi from "@/types/voice/voiceApi";
import query from "@/Utils/request/query";
import { VoiceError, type SpeechToText } from "@/voice/types";

/** The adapter that a session most likely names, to have it ready for the tap. */
export const USUAL_PROVIDER =
  import.meta.env.VITE_MOCK === "1" ? "fake" : "elevenlabs";

/**
 * The adapter with the name that the session route gives. Each loads only when it
 * is used, so the first page has none of them.
 */
export async function loadSpeechToText(
  provider: string,
): Promise<SpeechToText> {
  if (provider === "elevenlabs") {
    const { ElevenLabsSpeechToText } =
      await import("@/voice/providers/elevenlabs");
    return new ElevenLabsSpeechToText(query(voiceApi.session));
  }
  // Invented words must not reach a deployment, like the rest of the mock server.
  if (import.meta.env.DEV || import.meta.env.VITE_MOCK === "1") {
    if (provider === "fake") {
      const { FakeSpeechToText } = await import("@/voice/providers/fake");
      return new FakeSpeechToText();
    }
  }
  throw new VoiceError("provider");
}
