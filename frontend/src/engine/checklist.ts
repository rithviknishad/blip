import { nextDateAfter } from "@/engine/occurrence";
import type { DerivedStatus, EngineMission } from "@/engine/types";
import type { ChecklistItem } from "@/types/checklist";

export interface ShownItem {
  id: string;
  text: string;
  ticked: boolean;
}

/** Whoever has a checklist. A chapter happens once, so it has no recurrence. */
type Owner = { checklist: readonly ChecklistItem[] } & Partial<EngineMission>;

const OVER = new Set(["done", "skipped", "missed", "dormant"]);

/**
 * The date that a list is about, which is what a new tick is for. When the turn of now
 * is over, the list is for the next one: who packs on the evening before packs for
 * tomorrow.
 */
export function listDate(
  mission: EngineMission,
  derived: DerivedStatus,
  today: string,
): string {
  if (mission.recurrence.type === "once") return today;
  const now = derived.occurrence_date ?? today;
  if (!OVER.has(derived.status)) return now;
  return nextDateAfter(mission, now) ?? now;
}

/** The list as it is shown now. */
export function shownItems(
  owner: Owner,
  derived: DerivedStatus | null,
  today: string,
): ShownItem[] {
  const repeats = owner.recurrence && owner.recurrence.type !== "once";
  const date =
    repeats && derived
      ? listDate(owner as unknown as EngineMission, derived, today)
      : null;
  return owner.checklist.map(({ id, text, ticked_for }) => ({
    id,
    text,
    ticked: date === null ? ticked_for !== null : ticked_for === date,
  }));
}
