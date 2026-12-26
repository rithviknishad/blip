import type { EventRead, UndoRequest, UndoResponse } from "@/types/event/event";
import { Type, type PaginatedResponse } from "@/Utils/request/types";

export default {
  /**
   * Newest first. Filters: `mission`, `since` (occurred_at), `verb`, `for_status`,
   * and `counted`: not undone, oldest first, and each with the `kind` of its mission.
   */
  list: {
    path: "/api/v1/event/",
    method: "GET",
    TRes: Type<PaginatedResponse<EventRead>>(),
  },
  undo: {
    path: "/api/v1/event/{id}/undo/",
    method: "POST",
    TBody: Type<UndoRequest>(),
    TRes: Type<UndoResponse>(),
    write: true,
  },
} as const;
