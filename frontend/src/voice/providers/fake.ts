import type { VoiceSession } from "@/types/voice/voice";
import type { SpeechToText, SpeechToTextHandlers } from "@/voice/types";

/**
 * What it says next: a JSON list of sentences in sessionStorage. Each is taken
 * off when it begins. Add one at any time, such as after an answer.
 */
const SENTENCES = "blip.mock.voice";
const WORD_MS = 80;
/** Silence before a sentence counts as finished, as with the real service. */
const PAUSE_WORDS = 6;
const LOUD = 0.6;

function nextSentence(): string[] | null {
  const [next, ...rest] = JSON.parse(
    sessionStorage.getItem(SENTENCES) ?? "[]",
  ) as string[];
  if (next === undefined) return null;
  sessionStorage.setItem(SENTENCES, JSON.stringify(rest));
  return next.split(" ");
}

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
    const finished: string[] = [];
    let ahead: string[] | null = null;
    let said: string[] = [];
    let pause = 0;

    this.finish = () => {
      if (!said.length) return;
      const sentence = said.join(" ");
      said = [];
      finished.push(sentence);
      handlers.onFinal(sentence);
    };
    this.timer = setInterval(() => {
      ahead ??= nextSentence();
      const word = ahead?.shift();
      handlers.onLevel?.(word === undefined ? 0 : LOUD);
      if (word !== undefined) {
        said.push(word);
        pause = 0;
        handlers.onPartial([...finished, ...said].join(" "));
      } else if (ahead && ++pause === PAUSE_WORDS) {
        ahead = null;
        this.finish?.();
      }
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
