import type { DevicePosition, LocationErrorCode } from "@/lib/geolocation";
import { atom } from "jotai";

/** Where the user is now, or null. Packet 1N keeps it up to date. */
export const positionAtom = atom<DevicePosition | null>(null);

/** Why there is no position. `idle` until the user first asks for it. */
export const positionStateAtom = atom<
  "idle" | "waiting" | "found" | LocationErrorCode
>("idle");
