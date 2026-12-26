export interface VoiceSession {
  /** Picks the adapter in `src/voice/providers/`. */
  provider: string;
  /** Short-lived. Never stored. */
  token: string;
  expires_at: string;
  max_seconds: number;
  /** Settings for that adapter only. */
  options: Record<string, unknown>;
}

export interface SpeakRequest {
  /** At most 400 characters. */
  text: string;
}
