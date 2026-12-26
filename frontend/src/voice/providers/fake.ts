import type { VoiceSession } from "@/types/voice/voice";
import type { SpeechToText, SpeechToTextHandlers } from "@/voice/types";

/** What it says: a JSON list of sentences in sessionStorage. */
const SENTENCES = "blip.mock.voice";
const WORD_MS = 80;

/** Says sentences word by word, without a microphone. For tests and development. */
export class FakeSpeechToText implements SpeechToText {
  private timer: ReturnType<typeof setInterval> | undefined;
  /** Ends the sentence of now, with the words said so far. */
  private finish: (() => void) | null = null;

  async start(
    _session: VoiceSession | Promise<VoiceSession>,
    handlers: SpeechToTextHandlers,
  ) {
    this.cancel();
    const sentences = (
      JSON.parse(sessionStorage.getItem(SENTENCES) ?? "[]") as string[]
    ).map((sentence) => sentence.split(" "));
    const finished: string[] = [];
    let said: string[] = [];

    this.finish = () => {
      if (!said.length) return;
      const sentence = said.join(" ");
      said = [];
      finished.push(sentence);
      handlers.onFinal(sentence);
    };
    this.timer = setInterval(() => {
      const word = sentences[0]?.shift();
      if (word !== undefined) {
        said.push(word);
        handlers.onPartial([...finished, ...said].join(" "));
      } else if (sentences.shift()) this.finish?.();
      else clearInterval(this.timer);
    }, WORD_MS);
  }

  async stop() {
    clearInterval(this.timer);
    this.finish?.();
    this.finish = null;
  }

  cancel() {
    clearInterval(this.timer);
    this.finish = null;
  }
}
