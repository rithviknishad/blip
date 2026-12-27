import type { LocalDateTime } from "@/engine/types";

/** The moments that are worth an alert (ADR 0028). */
export type AlertKind = "starts" | "opens" | "overdue";

/** One line of the plan. */
export interface Alert {
  mission_id: string;
  /** `YYYY-MM-DD` */
  occurrence_date: string;
  kind: AlertKind;
  /** The instant to send it, ISO 8601. */
  at: string;
  /** When it starts, when it closes again, or when it was due. */
  about: LocalDateTime;
}

/** What a plan has to follow. */
export interface AlertRules {
  minutes_before: 5 | 15 | 30;
  /** `HH:MM`, on the user's clock. The same time twice means never quiet. */
  quiet_from: string;
  quiet_to: string;
}

export interface AlertSettings extends AlertRules {
  /** How many browsers show alerts. */
  devices: number;
  /** What a browser needs to subscribe. */
  public_key: string;
}

/** One browser that shows alerts. Its address is never told. */
export interface SubscriptionRead {
  id: string;
  created_date: string;
}

/** What a browser finds in a push message: docs/contracts/alert-message.json */
export interface AlertMessage {
  kind: AlertKind | "test";
  /** Of the mission. Empty for a test without one. */
  title: string;
  /** Empty for a test. */
  about: LocalDateTime;
  mission_id: string | null;
  occurrence_date: string | null;
  /** The first open items of its checklist and its chapter's. Missing when none is. */
  not_ticked?: string[];
  /** How many there are in all. */
  not_ticked_count?: number;
}
