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
  /** The words so far. Each call replaces the last one. */
  onPartial(text: string): void;
  /** One finished sentence. May be called several times. */
  onFinal(text: string): void;
  /** Loudness from 0 to 1, for the listening animation. */
  onLevel?(level: number): void;
  /** Listening has stopped and will not resume by itself. */
  onError(error: VoiceError): void;
}

export interface SpeechToText {
  /**
   * Opens the microphone. Must be called straight from a tap, so the session may
   * still be on its way. Throws a VoiceError.
   */
  start(
    session: VoiceSession | Promise<VoiceSession>,
    handlers: SpeechToTextHandlers,
  ): Promise<void>;
  /** Closes the microphone and waits for the last `onFinal`. */
  stop(): Promise<void>;
  /** Closes the microphone and drops what was not finished. */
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
