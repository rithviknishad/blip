import type { UserRead, UserUpdate } from "@/types/user/user";
import { Type } from "@/Utils/request/types";

export default {
  me: { path: "/api/v1/user/me/", method: "GET", TRes: Type<UserRead>() },
  updateMe: {
    path: "/api/v1/user/me/",
    method: "PATCH",
    TBody: Type<UserUpdate>(),
    TRes: Type<UserRead>(),
  },
} as const;
