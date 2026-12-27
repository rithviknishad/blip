/**
 * What a chapter is now, and which one is in focus (ADR 0029). Pure, and never stored,
 * as with missions. Nothing else decides what the focus changes.
 */
import { nextDateAfter } from "@/engine/occurrence";
import { addDays, dateOf, localDateTime } from "@/engine/time";
import type {
  ChapterMission,
  DeriveChaptersInput,
  DerivedChapter,
  DerivedChapters,
  DerivedStatus,
  EngineChapter,
  LocalDateTime,
} from "@/engine/types";

/**
 * Whether nothing is left to do in a mission: done or skipped, and no other turn until
 * the chapter is over. An errand that is overdue is still to do.
 */
export function isSettled(
  mission: ChapterMission,
  derived: DerivedStatus,
  today: string,
  lastDay: string | null,
): boolean {
  const { status, occurrence_date } = derived;
  if (mission.recurrence.type === "once")
    return status === "done" || status === "skipped";
  if (!["done", "skipped", "missed", "dormant"].includes(status)) return false;
  const next = nextDateAfter(mission, occurrence_date ?? today);
  return next === null || (lastDay !== null && next > lastDay);
}

/** The moment at which a chapter took the focus: when it began, or was chosen. */
function focusOf(chapter: EngineChapter, timezone: string): LocalDateTime {
  const began = `${chapter.starts_on}T00:00`;
  if (chapter.focused_at === null) return began;
  const chosen = localDateTime(chapter.focused_at, timezone);
  return chosen > began ? chosen : began;
}

/** The state of every chapter, by its ID. Exactly one of those that run is in focus. */
export function deriveChapters(input: DeriveChaptersInput): DerivedChapters {
  const { chapters, missions, derived, now, timezone } = input;
  const today = dateOf(localDateTime(now, timezone));
  const states: DerivedChapters = {};
  let focus: EngineChapter | null = null;

  for (const chapter of chapters) {
    const { id, starts_on, ends_on, ended_at } = chapter;
    const must = { settled: 0, total: 0 };
    const optional = { settled: 0, total: 0 };
    for (const mission of missions) {
      const own = derived[mission.id];
      if (mission.chapter !== id || !own) continue;
      const tally = mission.optional ? optional : must;
      tally.total++;
      if (isSettled(mission, own, today, ends_on)) tally.settled++;
    }

    let status: DerivedChapter["status"] = "running";
    const allDone = must.total > 0 && must.settled === must.total;
    if (ended_at !== null || (ends_on !== null && ends_on < today))
      status = "finished";
    else if (starts_on > today) status = "coming";
    else if (allDone) status = "finished";
    states[id] = { status, in_focus: false, must, optional };

    if (status !== "running") continue;
    if (!focus || comesLater(chapter, focus, timezone)) focus = chapter;
  }
  if (focus) states[focus.id]!.in_focus = true;
  return states;
}

/** Whether `a` took the focus after `b`. In the same moment, one of them always wins. */
function comesLater(a: EngineChapter, b: EngineChapter, timezone: string) {
  const byMinute = focusOf(a, timezone).localeCompare(focusOf(b, timezone));
  // Local times have no seconds, and I can choose two of them within a minute.
  const chosen = ({ focused_at }: EngineChapter) =>
    Date.parse(focused_at ?? "") || 0;
  return (byMinute || chosen(a) - chosen(b) || a.id.localeCompare(b.id)) > 0;
}

type InWorld = Pick<ChapterMission, "chapter"> & { derived: DerivedStatus };

/**
 * Whether a mission steps back for the chapter in focus. It never does when something
 * about it is under way, begins or runs out today.
 */
export function isInBackground(
  { chapter, derived }: InWorld,
  focus: string | null,
  today: string,
): boolean {
  if (focus === null || chapter === focus) return false;
  if (["active", "overdue", "upcoming"].includes(derived.status)) return false;
  const { ends_at } = derived;
  return ends_at === null || ends_at > `${addDays(today, 1)}T00:00`;
}

/** Sorts what belongs to the chapter in focus before everything else. */
export const byFocus =
  (focus: string | null) =>
  (a: Pick<InWorld, "chapter">, b: Pick<InWorld, "chapter">) =>
    focus === null
      ? 0
      : Number(b.chapter === focus) - Number(a.chapter === focus);
