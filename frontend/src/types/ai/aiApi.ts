import type { Brief, DirectorReply } from "@/ai/types";
import type { AiStatus, BriefRequest, DirectorRequest } from "@/types/ai/ai";
import { Type } from "@/Utils/request/types";

export default {
  /** Proposes commands. Nothing changes until the dispatcher runs them. */
  command: {
    path: "/api/v1/ai/command/",
    method: "POST",
    TBody: Type<DirectorRequest>(),
    TRes: Type<DirectorReply>(),
  },
  brief: {
    path: "/api/v1/ai/brief/",
    method: "POST",
    TBody: Type<BriefRequest>(),
    TRes: Type<Brief>(),
  },
  status: { path: "/api/v1/ai/status/", method: "GET", TRes: Type<AiStatus>() },
} as const;
