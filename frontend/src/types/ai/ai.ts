import type { Snapshot } from "@/ai/types";
import type { EventSource } from "@/types/event/event";

export type AiPartStatus = "ready" | "off" | "limit_reached";

export interface AiStatus {
  text: AiPartStatus;
  stt: AiPartStatus;
  tts: AiPartStatus;
  /** US dollars. */
  spent_this_month: number;
  /** US dollars. */
  monthly_limit: number;
}

export interface DirectorRequest {
  text: string;
  snapshot: Snapshot;
  source: Extract<EventSource, "text" | "voice">;
}

export interface BriefRequest {
  snapshot: Snapshot;
}
