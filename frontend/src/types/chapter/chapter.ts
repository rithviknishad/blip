import type { ChecklistItem, ChecklistItemWrite } from "@/types/checklist";
import type { MissionRead } from "@/types/mission/mission";

/** A part of life with a beginning and an end, such as a trip. ADR 0029. */
export interface ChapterRead {
  id: string;
  title: string;
  /** `YYYY-MM-DD`, as the last day in `ends_on`. */
  starts_on: string;
  ends_on: string | null;
  /** When the user put it in focus. An instant, as `ended_at`. */
  focused_at: string | null;
  /** When the user ended it, before all was done. */
  ended_at: string | null;
  checklist: ChecklistItem[];
  created_date: string;
  modified_date: string;
}

type ChapterFields = Omit<
  ChapterRead,
  "id" | "checklist" | "created_date" | "modified_date"
> & { checklist: ChecklistItemWrite[] };

/** `id` is chosen on the device, as that of a mission. */
export type ChapterCreate = Pick<ChapterFields, "title" | "starts_on"> &
  Partial<ChapterFields> & { id?: string };

/** Only the fields that are sent change. Missions move along only with `move`. */
export type ChapterUpdate = Partial<ChapterFields>;

export interface ChapterMove {
  /** Forward, or back when it is negative. */
  days: number;
  /** The missions that move along. The app leaves out what is finished. */
  missions: string[];
}

export interface ChapterMoved {
  chapter: ChapterRead;
  missions: MissionRead[];
}
