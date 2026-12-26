import type { VoiceSession } from "@/types/voice/voice";
import { loadSpeechToText, USUAL_PROVIDER } from "@/voice/providers";
import type { SpeechToText, SpeechToTextHandlers } from "@/voice/types";

let usual: SpeechToText | null = null;

/** Loads the usual adapter. Without a connection, the next tap loads it. */
export async function prepareEars() {
  try {
    usual ??= await loadSpeechToText(USUAL_PROVIDER);
  } catch {
    usual = null;
  }
}

/**
 * Opens the microphone, straight from a tap. iOS refuses it when anything was
 * awaited before, so the usual adapter starts while the session is on its way.
 */
export function listen(
  coming: Promise<VoiceSession>,
  handlers: SpeechToTextHandlers,
): { opened: Promise<void>; close: () => void } {
  let ears = usual;
  let closed = false;

  const open = async () => {
    if (ears) {
      let other = false;
      const session = coming.then((given) => {
        other = given.provider !== USUAL_PROVIDER;
        if (other) throw new Error("another provider");
        return given;
      });
      session.catch(() => undefined);
      try {
        return await ears.start(session, handlers);
      } catch (error) {
        if (!other || closed) throw error;
      }
    }
    const session = await coming;
    ears = await loadSpeechToText(session.provider);
    if (!closed) await ears.start(session, handlers);
  };
  return {
    opened: open(),
    close: () => {
      closed = true;
      ears?.cancel();
    },
  };
}
