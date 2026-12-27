export const RECORD_VERBS = [
  "started",
  "arrived",
  "completed",
  "skipped",
] as const;
export type RecordVerb = (typeof RECORD_VERBS)[number];

export const EVENT_VERBS = [
  "created",
  "updated",
  "deleted",
  ...RECORD_VERBS,
  "undone",
] as const;
export type EventVerb = (typeof EVENT_VERBS)[number];

export const EVENT_SOURCES = [
  "form",
  "text",
  "voice",
  "suggestion",
  "map",
  "gps",
  /** An agent over MCP, with a key of its own. */
  "agent",
] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];

export interface EventRead {
  id: string;
  verb: EventVerb;
  mission: string | null;
  place: string | null;
  chapter: string | null;
  occurrence_date: string | null;
  /** When it happened on the device. ISO 8601 with an offset. */
  occurred_at: string;
  source: EventSource;
  command_id: string;
  batch_id: string | null;
  /** The event that this one undid. */
  reverts: string | null;
  created_date: string;
}

export interface RecordEvent {
  verb: RecordVerb;
  occurrence_date: string;
}

export interface UndoRequest {
  scope?: "event" | "batch";
}

export interface UndoResponse {
  events: EventRead[];
}
