import { useOnline } from "@/Utils/request/connectivity";
import { queryClient } from "@/Utils/request/queryClient";
import { useEffect } from "react";

const RETRY_MS = 20_000;

/**
 * While the API is out of reach, tries again now and then. The phone does not
 * say when a private network is back, only when any network is.
 */
export function useReconnect() {
  const online = useOnline();
  useEffect(() => {
    if (online) return;
    const retry = () => {
      if (document.visibilityState === "visible")
        void queryClient.refetchQueries({ type: "active" });
    };
    const timer = setInterval(retry, RETRY_MS);
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [online]);
}
