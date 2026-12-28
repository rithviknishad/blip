import type { VoiceSession } from "@/types/voice/voice";
import { loadSpeechToText, USUAL_PROVIDER } from "@/voice/providers";
import type { SpeechToText, SpeechToTextHandlers } from "@/voice/types";

let usual: SpeechToText | null = null;

/** Loads the usual adapter. Without a connection, the next press loads it. */
export async function prepareEars() {
  try {
    usual ??= await loadSpeechToText(USUAL_PROVIDER);
  } catch {
    usual = null;
  }
}

/**
 * Opens the microphone, straight from a press. iOS refuses it when anything was
 * awaited before, so the usual adapter starts while the session is on its way.
 */
export function listen(
  coming: Promise<VoiceSession>,
  handlers: SpeechToTextHandlers,
): {
  /** Fails when the microphone or the session can't be had. */
  opened: Promise<void>;
  /** That was all. Gives what was said. */
  finish: () => Promise<string>;
  close: () => void;
} {
  let ears = usual;
  /** I have let go. No microphone may open after that. */
  let over = false;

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
        if (!other) throw error;
        if (over) return;
      }
    }
    const session = await coming;
    if (over) return;
    ears = await loadSpeechToText(session.provider);
    if (!over) await ears.start(session, handlers);
  };
  return {
    opened: open(),
    finish: async () => {
      over = true;
      return (await ears?.finish()) ?? "";
    },
    close: () => {
      over = true;
      ears?.cancel();
    },
  };
}
