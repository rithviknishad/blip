import type { TokenCreate, TokenCreated, TokenRead } from "@/types/token/token";
import { Type, type PaginatedResponse } from "@/Utils/request/types";

export default {
  list: {
    path: "/api/v1/user/token/",
    method: "GET",
    TRes: Type<PaginatedResponse<TokenRead>>(),
  },
  create: {
    path: "/api/v1/user/token/",
    method: "POST",
    TBody: Type<TokenCreate>(),
    TRes: Type<TokenCreated>(),
  },
  remove: {
    path: "/api/v1/user/token/{id}/",
    method: "DELETE",
    TRes: Type<null>(),
  },
} as const;
