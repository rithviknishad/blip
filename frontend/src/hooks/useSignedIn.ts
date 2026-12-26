import { isSignedIn, subscribeSession } from "@/Utils/request/session";
import { useSyncExternalStore } from "react";

export function useSignedIn() {
  return useSyncExternalStore(subscribeSession, isSignedIn, () => false);
}
