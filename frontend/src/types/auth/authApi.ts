import type { LoginRequest, TokenPair } from "@/types/auth/auth";
import { Type } from "@/Utils/request/types";

export default {
  login: {
    path: "/api/v1/auth/login/",
    method: "POST",
    TBody: Type<LoginRequest>(),
    TRes: Type<TokenPair>(),
    noAuth: true,
  },
  refresh: {
    path: "/api/v1/auth/token/refresh/",
    method: "POST",
    TBody: Type<Pick<TokenPair, "refresh">>(),
    TRes: Type<TokenPair>(),
    noAuth: true,
  },
  logout: {
    path: "/api/v1/auth/logout/",
    method: "POST",
    TRes: Type<null>(),
  },
} as const;
