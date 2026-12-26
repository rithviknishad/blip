/**
 * What the voice panel shows. A pure reducer: it knows nothing of the
 * microphone, sound or the network. Whoever runs the conversation turns what
 * happens there into events. Packet 2D.
 */
import type { Answer, Outcome } from "@/ai/director";
import type { VoiceErrorCode } from "@/voice/types";

/** An answer to a question. A yes that deletes something says so with its tone. */
export interface VoiceAnswer extends Answer {
  tone?: "main" | "danger";
}

export type VoiceState =
  | { type: "closed" }
  /** `words` so far, and how loud it is, from 0 to 1. */
  | { type: "listening"; words: string; level: number }
  | { type: "thinking"; words: string }
  /** What Blip answered. It stays until I talk again or close the panel. */
  | { type: "answer"; line: string }
  | { type: "question"; line: string; answers: VoiceAnswer[] }
  /** The same as `answer`, while Blip says it aloud. */
  | { type: "speaking"; line: string }
  | { type: "silent" }
  | { type: "error"; code: VoiceErrorCode }
  | { type: "offline" };

type VoiceOutcome =
  | Exclude<Outcome, { type: "question" }>
  | { type: "question"; question: string; answers: VoiceAnswer[] };

export type VoiceEvent =
  /** The microphone opens, for the first time or for another try. */
  | { type: "open" }
  /** The words so far. Each one replaces the last. */
  | { type: "partial"; words: string }
  /** A finished sentence. Without words: the time ran out and nobody spoke. */
  | { type: "final"; words: string }
  | { type: "level"; level: number }
  /** "Stop": what was heard is dropped. */
  | { type: "stop" }
  /** "That's it": what was heard is the whole sentence. */
  | { type: "send_now" }
  /** What the director made of it. `aloud` when Blip is going to say it. */
  | { type: "outcome"; outcome: VoiceOutcome; aloud?: boolean }
  /** Blip has finished talking. */
  | { type: "spoken" }
  /** I talked, or tapped, while Blip was talking. */
  | { type: "interrupted" }
  | { type: "failed"; code: VoiceErrorCode }
  | { type: "close" };

export const CLOSED: VoiceState = { type: "closed" };
const LISTENING: VoiceState = { type: "listening", words: "", level: 0 };

/** Without a connection it is not a fault of the voice, and typing waits too. */
const failure = (code: VoiceErrorCode): VoiceState =>
  code === "network" ? { type: "offline" } : { type: "error", code };

function afterOutcome(
  outcome: VoiceOutcome,
  aloud: boolean,
): VoiceState | null {
  switch (outcome.type) {
    case "done":
      if (!outcome.reply) return LISTENING;
      return { type: aloud ? "speaking" : "answer", line: outcome.reply };
    case "question":
      return {
        type: "question",
        line: outcome.question,
        answers: outcome.answers,
      };
    case "list":
      return CLOSED; // The list lies where the panel is.
    case "declined":
      return LISTENING;
    case "cancelled":
      return null; // Whoever cancelled it knows what comes next.
    case "failed":
      return failure(outcome.reason === "offline" ? "network" : "provider");
  }
}

/** An event that does not fit the state changes nothing: the same object comes back. */
export function voiceReducer(state: VoiceState, event: VoiceEvent): VoiceState {
  const { type } = state;
  /** The microphone is open and it is my turn. */
  const mayTalk =
    type === "listening" || type === "answer" || type === "question";

  switch (event.type) {
    case "open": {
      const fits =
        type === "closed" ||
        type === "answer" ||
        type === "silent" ||
        type === "error" ||
        type === "offline";
      return fits ? LISTENING : state;
    }
    case "partial": {
      const { words } = event;
      if (type === "listening") return { ...state, words };
      // The next thing I say takes the place of what Blip said. While Blip
      // thinks, it means that the sentence was not over.
      return (mayTalk || type === "thinking") && words.trim()
        ? { type: "listening", words, level: 0 }
        : state;
    }
    case "final": {
      const { words } = event;
      if (mayTalk && words.trim()) return { type: "thinking", words };
      return type === "listening" ? { type: "silent" } : state;
    }
    case "level":
      return type === "listening"
        ? { ...state, level: Math.min(1, Math.max(0, event.level)) }
        : state;
    case "stop":
      return type === "listening" ? CLOSED : state;
    case "send_now":
      return type === "listening" && state.words.trim()
        ? { type: "thinking", words: state.words }
        : state;
    case "outcome":
      if (type !== "thinking") return state;
      return afterOutcome(event.outcome, event.aloud ?? false) ?? state;
    case "spoken":
      return type === "speaking" ? { type: "answer", line: state.line } : state;
    case "interrupted":
      return type === "speaking" ? LISTENING : state;
    case "failed": {
      const running = mayTalk || type === "thinking" || type === "speaking";
      return running ? failure(event.code) : state;
    }
    case "close":
      return type === "closed" ? state : CLOSED;
  }
}
