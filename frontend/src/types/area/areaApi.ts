import type { AreaCreate, AreaRead, AreaUpdate } from "@/types/area/area";
import { Type, type PaginatedResponse } from "@/Utils/request/types";

export default {
  list: {
    path: "/api/v1/area/",
    method: "GET",
    TRes: Type<PaginatedResponse<AreaRead>>(),
  },
  /** Asking for an area that is there returns it. A failed one is tried again. */
  request: {
    path: "/api/v1/area/",
    method: "POST",
    TBody: Type<AreaCreate>(),
    TRes: Type<AreaRead>(),
  },
  update: {
    path: "/api/v1/area/{id}/",
    method: "PATCH",
    TBody: Type<AreaUpdate>(),
    TRes: Type<AreaRead>(),
  },
  remove: {
    path: "/api/v1/area/{id}/",
    method: "DELETE",
    TRes: Type<null>(),
  },
} as const;
