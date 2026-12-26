import type { EarlierTurn, Snapshot } from "@/ai/types";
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
  /** Oldest first, at most 3. Only when `text` answers a question. */
  earlier?: EarlierTurn[];
  snapshot: Snapshot;
  source: Extract<EventSource, "text" | "voice">;
}

export interface BriefRequest {
  snapshot: Snapshot;
}
