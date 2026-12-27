import type { ChecklistItem, ChecklistItemWrite } from "@/types/checklist";
import type { IsoWeekday } from "@/types/place/place";

export const MISSION_KINDS = ["main", "chore", "exploration"] as const;
export type MissionKind = (typeof MISSION_KINDS)[number];

export type Recurrence =
  | { type: "once" }
  | { type: "daily"; every: number }
  | { type: "weekly"; every: number; days: IsoWeekday[] }
  | { type: "monthly"; every: number; day_of_month: number }
  | { type: "roster" };

/** One date of a repeating mission. Times are `HH:MM`, dates `YYYY-MM-DD`. */
export interface MissionDay {
  date: string;
  window_start: string | null;
  window_end: string | null;
  cancelled: boolean;
}

interface MissionBase {
  title: string;
  kind: MissionKind;
  /** Place ID. */
  place: string | null;
  starts_on: string;
  ends_on: string | null;
  due_on: string | null;
  window_start: string | null;
  window_end: string | null;
  recurrence: Recurrence;
  /** Mission IDs that must be settled first. */
  after: string[];
  estimate_minutes: number | null;
  notes: string;
  /** Chapter ID. */
  chapter: string | null;
  /** Its chapter is complete without it. Means nothing outside of a chapter. */
  optional: boolean;
}

export interface MissionRead extends MissionBase {
  id: string;
  /** One per date, sorted. Changed only with `set_days`. */
  overrides: MissionDay[];
  checklist: ChecklistItem[];
  created_date: string;
  modified_date: string;
}

/** `id` is chosen on the device, so a mission exists before the server answers. */
export type MissionCreate = Pick<MissionBase, "title" | "kind" | "starts_on"> &
  Partial<MissionBase> & { id?: string; checklist?: ChecklistItemWrite[] };

/** Only the fields that are sent change. */
export type MissionUpdate = Partial<MissionBase> & {
  checklist?: ChecklistItemWrite[];
};

export interface MissionSetDays {
  days: MissionDay[];
}
