/** One thing to bring or to look after, on a mission or a chapter. */
export interface ChecklistItem {
  id: string;
  text: string;
  /**
   * The date that it was ticked for. On a repeating mission it counts only for that
   * occurrence, so the list is empty again the next time.
   */
  ticked_for: string | null;
}

/** How a list is sent. An item whose `id` was there keeps its tick. */
export type ChecklistItemWrite = Pick<ChecklistItem, "id" | "text">;

export interface TickRequest {
  /** Item IDs. */
  items: string[];
  ticked_for: string | null;
}
