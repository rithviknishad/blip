/**
 * Whether the API can be reached. `navigator.onLine` is not enough: the API is
 * on a private network, so the phone can be online and the API out of reach.
 * `callApi` reports what really happened.
 */
import { useSyncExternalStore } from "react";

export type Connection =
  | "online"
  /** The device has no network at all. */
  | "offline"
  /** The device has a network, but the API does not answer. */
  | "unreachable";

const deviceIsOffline = () =>
  typeof navigator !== "undefined" && navigator.onLine === false;

let connection: Connection = deviceIsOffline() ? "offline" : "online";
const listeners = new Set<() => void>();

export function getConnection() {
  return connection;
}

export function reportOnline(reached: boolean) {
  const next = reached
    ? "online"
    : deviceIsOffline()
      ? "offline"
      : "unreachable";
  if (next === connection) return;
  connection = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useConnection(): Connection {
  return useSyncExternalStore(subscribe, getConnection, () => "online");
}

export function useOnline() {
  return useConnection() === "online";
}

if (typeof window !== "undefined") {
  window.addEventListener("offline", () => reportOnline(false));
}
