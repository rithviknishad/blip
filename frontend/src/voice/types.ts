/**
 * Ears and a mouth around the text director. Frozen: packets 2B and 2E fill
 * these in. Only `src/voice/providers/` may know which vendor is behind them.
 */
import type { VoiceSession } from "@/types/voice/voice";

export type VoiceErrorCode =
  | "permission_denied"
  | "no_microphone"
  | "session_expired"
  | "network"
  | "provider";

export class VoiceError extends Error {
  readonly code: VoiceErrorCode;

  constructor(code: VoiceErrorCode, cause?: unknown) {
    super(code, { cause });
    this.name = "VoiceError";
    this.code = code;
  }
}

export interface SpeechToTextHandlers {
  /** The microphone is on. What is said from here on is heard. */
  onOpen(): void;
  /**
   * The words so far. Each call replaces the last one. It is a guess: noise can
   * look like a word for a moment. Show it, and never act on it.
   */
  onPartial(text: string): void;
  /** Loudness from 0 to 1, to show that it hears me. */
  onLevel?(level: number): void;
  /** Listening has stopped and will not resume by itself. */
  onError(error: VoiceError): void;
}

/** Hears me from `start` to `finish`. I say when, and never the sound (ADR 0030). */
export interface SpeechToText {
  /**
   * Opens the microphone. Must be called straight from a press, so the session may
   * still be on its way. Throws a VoiceError.
   */
  start(
    session: VoiceSession | Promise<VoiceSession>,
    handlers: SpeechToTextHandlers,
  ): Promise<void>;
  /**
   * That was all. Closes the microphone, and gives everything that was said, or ""
   * for nothing, a cancel or an error. Called again, it gives the same.
   */
  finish(): Promise<string>;
  /** Closes the microphone and drops all of it. */
  cancel(): void;
}

export interface SpeechPlayer {
  /** Resolves when the audio has ended or was stopped. */
  play(audio: Blob): Promise<void>;
  /** Stops at once, for example when the user interrupts. */
  stop(): void;
  /** Call it from a tap. iOS then allows sound that starts later, without one. */
  unlock(): void;
  readonly playing: boolean;
}
