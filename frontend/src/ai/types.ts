/**
 * What the text director reads and returns. Frozen: packet 1J fills it in.
 * Built only by `src/ai/snapshot.ts`. The server rejects unknown keys.
 */
import type { CommandName } from "@/commands/schemas";
import type {
  ChapterStatus,
  LocalDateTime,
  LockReason,
  MissionStatus,
} from "@/engine/types";
import type { MissionKind, Recurrence } from "@/types/mission/mission";
import type { PlaceCategory } from "@/types/place/place";

export interface SnapshotDay {
  date: string;
  start: string | null;
  end: string | null;
}

export interface SnapshotItem {
  text: string;
  ticked: boolean;
}

export interface SnapshotMission {
  id: string;
  title: string;
  kind: MissionKind;
  status: MissionStatus;
  reason: LockReason | null;
  waiting_for: string[];
  starts_at: LocalDateTime | null;
  ends_at: LocalDateTime | null;
  unlocks_at: LocalDateTime | null;
  repeats: Recurrence["type"];
  next_days: SnapshotDay[];
  /** The place's name, never its position. */
  place: string | null;
  /** Rough, such as "about 2 km". */
  distance: string | null;
  estimate_minutes: number | null;
  /** Chapter ID. */
  chapter: string | null;
  optional: boolean;
  checklist: SnapshotItem[];
}

export interface SnapshotChapter {
  id: string;
  title: string;
  status: Exclude<ChapterStatus, "finished">;
  in_focus: boolean;
  starts_on: string;
  ends_on: string | null;
  /** How many missions still have to be done in it. */
  to_do: number;
  checklist: SnapshotItem[];
}

export interface SnapshotPlace {
  id: string;
  name: string;
  aliases: string[];
  category: PlaceCategory;
  distance: string | null;
}

/** Never holds coordinates, notes, addresses or past movement. */
export interface Snapshot {
  now: LocalDateTime;
  /** English name, such as "Monday". */
  weekday: string;
  timezone: string;
  missions: SnapshotMission[];
  places: SnapshotPlace[];
  chapters: SnapshotChapter[];
}

/** Checked against the engine before it is shown. */
export interface Brief {
  headline: string;
  next_mission_id: string | null;
  reason: string;
  /** Mission IDs. */
  order: string[];
}

/** Unchecked until the dispatcher has validated `args`. */
export interface CommandProposal {
  name: CommandName;
  args: Record<string, unknown>;
}

/** What was said and asked before, when the new text answers a question. */
export interface EarlierTurn {
  text: string;
  question: string;
}

export interface DirectorReply {
  commands: CommandProposal[];
  /** Shown only after the commands worked. Empty when there is a question. */
  reply: string;
  /**
   * Set when one more fact is needed. `commands` is then empty, or holds one
   * `find_place`, whose results are offered as answers.
   */
  question: string | null;
  /** Short answers to `question`, ready to send as text. At most 4. */
  options: string[];
  /** The mission that `reply` is about. The app opens it. */
  mission_id: string | null;
  /** They have time to spare: the minutes they said, or 0 when they said none. */
  free_minutes: number | null;
  /** They look for a kind of place around them. The app finds it on the map. */
  nearby: NearbyAsk | null;
}

export interface NearbyAsk {
  /** In plural, as in "5 pharmacies on the map". */
  what: string;
  /** Values of OpenStreetMap, such as `restaurant`. */
  kinds: string[];
  /** What the name or the cuisine has to say, any of them. Often none. */
  words: string[];
}
