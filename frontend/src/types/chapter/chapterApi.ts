import type {
  ChapterCreate,
  ChapterMove,
  ChapterMoved,
  ChapterRead,
  ChapterUpdate,
} from "@/types/chapter/chapter";
import type { TickRequest } from "@/types/checklist";
import { Type, type PaginatedResponse } from "@/Utils/request/types";

export default {
  list: {
    path: "/api/v1/chapter/",
    method: "GET",
    TRes: Type<PaginatedResponse<ChapterRead>>(),
  },
  retrieve: {
    path: "/api/v1/chapter/{id}/",
    method: "GET",
    TRes: Type<ChapterRead>(),
  },
  create: {
    path: "/api/v1/chapter/",
    method: "POST",
    TBody: Type<ChapterCreate>(),
    TRes: Type<ChapterRead>(),
    write: true,
  },
  update: {
    path: "/api/v1/chapter/{id}/",
    method: "PATCH",
    TBody: Type<ChapterUpdate>(),
    TRes: Type<ChapterRead>(),
    write: true,
  },
  delete: {
    path: "/api/v1/chapter/{id}/",
    method: "DELETE",
    TRes: Type<null>(),
    write: true,
  },
  tick: {
    path: "/api/v1/chapter/{id}/tick/",
    method: "POST",
    TBody: Type<TickRequest>(),
    TRes: Type<ChapterRead>(),
    write: true,
  },
  move: {
    path: "/api/v1/chapter/{id}/move/",
    method: "POST",
    TBody: Type<ChapterMove>(),
    TRes: Type<ChapterMoved>(),
    write: true,
  },
} as const;
