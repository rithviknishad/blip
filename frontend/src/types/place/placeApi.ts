import type {
  PlaceCreate,
  PlaceRead,
  PlaceSearchResult,
  PlaceUpdate,
} from "@/types/place/place";
import { Type, type PaginatedResponse } from "@/Utils/request/types";

export default {
  list: {
    path: "/api/v1/place/",
    method: "GET",
    TRes: Type<PaginatedResponse<PlaceRead>>(),
  },
  retrieve: {
    path: "/api/v1/place/{id}/",
    method: "GET",
    TRes: Type<PlaceRead>(),
  },
  create: {
    path: "/api/v1/place/",
    method: "POST",
    TBody: Type<PlaceCreate>(),
    TRes: Type<PlaceRead>(),
    write: true,
  },
  update: {
    path: "/api/v1/place/{id}/",
    method: "PATCH",
    TBody: Type<PlaceUpdate>(),
    TRes: Type<PlaceRead>(),
    write: true,
  },
  delete: {
    path: "/api/v1/place/{id}/",
    method: "DELETE",
    TRes: Type<null>(),
    write: true,
  },
  /** Called when the user submits a search, never on each key press. */
  searchExternal: {
    path: "/api/v1/place/search_external/",
    method: "GET",
    TRes: Type<{ results: PlaceSearchResult[] }>(),
  },
} as const;
