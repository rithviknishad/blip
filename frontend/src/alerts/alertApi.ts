import type {
  Alert,
  AlertRules,
  AlertSettings,
  SubscriptionRead,
} from "@/alerts/types";
import { Type } from "@/Utils/request/types";

/**
 * None of these changes a place or a mission, so none is a command. The answer to
 * a plan has the settings that it has to follow.
 */
export default {
  settings: {
    path: "/api/v1/alert/settings/",
    method: "GET",
    TRes: Type<AlertSettings>(),
  },
  updateSettings: {
    path: "/api/v1/alert/settings/",
    method: "PATCH",
    TBody: Type<Partial<AlertRules>>(),
    TRes: Type<AlertSettings>(),
  },
  plan: {
    path: "/api/v1/alert/plan/",
    method: "PUT",
    TBody: Type<Alert[]>(),
    TRes: Type<AlertSettings>(),
  },
  subscribe: {
    path: "/api/v1/alert/subscription/",
    method: "POST",
    TBody: Type<PushSubscriptionJSON>(),
    TRes: Type<SubscriptionRead>(),
  },
  unsubscribe: {
    path: "/api/v1/alert/subscription/{id}/",
    method: "DELETE",
    TRes: Type<null>(),
  },
  test: {
    path: "/api/v1/alert/subscription/{id}/test/",
    method: "POST",
    TBody: Type<{ mission_id: string | null }>(),
    TRes: Type<null>(),
  },
} as const;
