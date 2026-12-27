import type { EarlierTurn, Snapshot } from "@/ai/types";
import type { LocalDateTime } from "@/engine/types";
import type { EventSource } from "@/types/event/event";
import type { PlaceCategory } from "@/types/place/place";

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

/** A place that may become a side mission. Never holds where it is. */
export interface SuggestCandidate {
  /** `c1` to `c20`, made up for one request. */
  ref: string;
  name: string;
  category: PlaceCategory;
  /** Rough, such as "about 700 m". */
  distance: string | null;
  open_until: LocalDateTime | null;
}

export interface SuggestRequest {
  snapshot: Snapshot;
  free_minutes: number;
  candidates: SuggestCandidate[];
}

export interface Suggestion {
  ref: string;
  title: string;
  reason: string;
}
