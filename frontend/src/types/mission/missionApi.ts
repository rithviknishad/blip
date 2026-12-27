import type { TickRequest } from "@/types/checklist";
import type { EventRead, RecordEvent } from "@/types/event/event";
import type {
  MissionCreate,
  MissionRead,
  MissionSetDays,
  MissionUpdate,
} from "@/types/mission/mission";
import { Type, type PaginatedResponse } from "@/Utils/request/types";

export default {
  list: {
    path: "/api/v1/mission/",
    method: "GET",
    TRes: Type<PaginatedResponse<MissionRead>>(),
  },
  retrieve: {
    path: "/api/v1/mission/{id}/",
    method: "GET",
    TRes: Type<MissionRead>(),
  },
  create: {
    path: "/api/v1/mission/",
    method: "POST",
    TBody: Type<MissionCreate>(),
    TRes: Type<MissionRead>(),
    write: true,
  },
  update: {
    path: "/api/v1/mission/{id}/",
    method: "PATCH",
    TBody: Type<MissionUpdate>(),
    TRes: Type<MissionRead>(),
    write: true,
  },
  delete: {
    path: "/api/v1/mission/{id}/",
    method: "DELETE",
    TRes: Type<null>(),
    write: true,
  },
  setDays: {
    path: "/api/v1/mission/{id}/set_days/",
    method: "POST",
    TBody: Type<MissionSetDays>(),
    TRes: Type<MissionRead>(),
    write: true,
  },
  tick: {
    path: "/api/v1/mission/{id}/tick/",
    method: "POST",
    TBody: Type<TickRequest>(),
    TRes: Type<MissionRead>(),
    write: true,
  },
  record: {
    path: "/api/v1/mission/{id}/record/",
    method: "POST",
    TBody: Type<RecordEvent>(),
    TRes: Type<EventRead>(),
    write: true,
  },
} as const;
