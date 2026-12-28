import type { VoiceSession } from "@/types/voice/voice";
import type { SpeechToText, SpeechToTextHandlers } from "@/voice/types";

/**
 * What it says next: a JSON list of sentences in sessionStorage. Each is taken
 * off when it begins. One for each time that the microphone is open.
 */
const SENTENCES = "blip.mock.voice";
const WORD_MS = 80;
const LOUD = 0.6;

function nextSentence(): string[] | null {
  const [next, ...rest] = JSON.parse(
    sessionStorage.getItem(SENTENCES) ?? "[]",
  ) as string[];
  if (next === undefined) return null;
  sessionStorage.setItem(SENTENCES, JSON.stringify(rest));
  return next.split(" ");
}

/** Says a sentence word by word, without a microphone. For tests and development. */
export class FakeSpeechToText implements SpeechToText {
  private timer: ReturnType<typeof setInterval> | undefined;
  private said: string[] = [];

  async start(
    _session: VoiceSession | Promise<VoiceSession>,
    handlers: SpeechToTextHandlers,
  ) {
    this.cancel();
    handlers.onOpen();
    let ahead: string[] | null = null;
    this.timer = setInterval(() => {
      ahead ??= nextSentence();
      const word = ahead?.shift();
      handlers.onLevel?.(word === undefined ? 0 : LOUD);
      if (word === undefined) return;
      this.said.push(word);
      handlers.onPartial(this.said.join(" "));
    }, WORD_MS);
  }

  /** The words said so far. The rest of the sentence was cut off. */
  async finish() {
    clearInterval(this.timer);
    return this.said.join(" ");
  }

  cancel() {
    clearInterval(this.timer);
    this.said = [];
  }
}
