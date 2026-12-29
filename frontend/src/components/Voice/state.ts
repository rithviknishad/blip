/**
 * What the voice panel shows. A pure reducer: it knows nothing of the
 * microphone, sound or the network. Whoever runs the conversation turns what
 * happens there into events. Packet 2D, and ADR 0030.
 */
import type { Answer, Outcome } from "@/ai/director";
import type { VoiceErrorCode } from "@/voice/types";

/** An answer to a question. A yes that deletes something says so with its tone. */
export interface VoiceAnswer extends Answer {
  tone?: "main" | "danger";
}

/**
 * How I hold the microphone, which says how it ends:
 * - `hold`: my finger is on it. Letting go sends.
 * - `drop`: my finger has slid away. Letting go throws it away.
 * - `free`: hands-free. A tap sends it or throws it away.
 */
export type Grip = "hold" | "drop" | "free";

export type VoiceState =
  | { type: "closed" }
  /** The microphone is mine, from the press until I say that I have finished. */
  | {
      type: "listening";
      /** The words so far. */
      words: string;
      /** How loud it is, from 0 to 1. */
      level: number;
      grip: Grip;
      /** The microphone is on. Before that, nothing is heard. */
      on: boolean;
      /** The longest time is over. It hears no more, and waits for me. */
      full: boolean;
    }
  | { type: "thinking"; words: string }
  /** What Blip answered. */
  | { type: "answer"; line: string }
  | { type: "question"; line: string; answers: VoiceAnswer[] }
  /** The same as `answer`, while Blip says it aloud. */
  | { type: "speaking"; line: string }
  /** Nothing was heard. `early`: I let go before the microphone was on. */
  | { type: "silent"; early: boolean }
  | { type: "error"; code: VoiceErrorCode }
  | { type: "offline" };

type VoiceOutcome =
  | Exclude<Outcome, { type: "question" } | { type: "places" }>
  | { type: "question"; question: string; answers: VoiceAnswer[] };

export type VoiceEvent =
  /** I pressed the microphone. */
  | { type: "open"; grip: Grip }
  /** It is on. */
  | { type: "on" }
  | { type: "grip"; grip: Grip }
  /** The words so far. Each one replaces the last. */
  | { type: "partial"; words: string }
  | { type: "level"; level: number }
  | { type: "full" }
  /** I have finished, and Blip has my words. */
  | { type: "sent"; words: string }
  /** I had finished, and there were none. */
  | { type: "nothing"; early: boolean }
  /** What the director made of it. `aloud` when Blip is going to say it. */
  | { type: "outcome"; outcome: VoiceOutcome; aloud?: boolean }
  /** Blip has finished talking, or I stopped it. */
  | { type: "spoken" }
  | { type: "failed"; code: VoiceErrorCode }
  | { type: "close" };

export const CLOSED: VoiceState = { type: "closed" };

/** Without a connection it is not a fault of the voice, and typing waits too. */
const failure = (code: VoiceErrorCode): VoiceState =>
  code === "network" ? { type: "offline" } : { type: "error", code };

function afterOutcome(
  outcome: VoiceOutcome,
  aloud: boolean,
): VoiceState | null {
  switch (outcome.type) {
    case "done":
      if (!outcome.reply) return CLOSED; // The map and the notice say it.
      return { type: aloud ? "speaking" : "answer", line: outcome.reply };
    case "question":
      return {
        type: "question",
        line: outcome.question,
        answers: outcome.answers,
      };
    case "list": // The list lies where the panel is.
    case "declined":
      return CLOSED;
    case "cancelled":
      return null; // Whoever cancelled it knows what comes next.
    case "failed":
      return failure(outcome.reason === "offline" ? "network" : "provider");
  }
}

/** An event that does not fit the state changes nothing: the same object comes back. */
export function voiceReducer(state: VoiceState, event: VoiceEvent): VoiceState {
  const { type } = state;
  switch (event.type) {
    case "open":
      return {
        type: "listening",
        words: "",
        level: 0,
        grip: event.grip,
        on: false,
        full: false,
      };
    case "on":
      return type === "listening" ? { ...state, on: true } : state;
    case "grip":
      return type === "listening" ? { ...state, grip: event.grip } : state;
    case "partial":
      // The last ones come when I have let go already.
      return type === "listening" || type === "thinking"
        ? { ...state, words: event.words }
        : state;
    case "level":
      return type === "listening" && !state.full
        ? { ...state, level: Math.min(1, Math.max(0, event.level)) }
        : state;
    case "full":
      return type === "listening" ? { ...state, level: 0, full: true } : state;
    case "sent":
      return { type: "thinking", words: event.words };
    case "nothing":
      return { type: "silent", early: event.early };
    case "outcome":
      if (type !== "thinking") return state;
      return afterOutcome(event.outcome, event.aloud ?? false) ?? state;
    case "spoken":
      return type === "speaking" ? { type: "answer", line: state.line } : state;
    case "failed":
      return type === "closed" ? state : failure(event.code);
    case "close":
      return type === "closed" ? state : CLOSED;
  }
}
