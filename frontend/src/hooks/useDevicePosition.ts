import {
  getDevicePosition,
  LocationError,
  type DevicePosition,
  type LocationErrorCode,
} from "@/lib/geolocation";
import { useState } from "react";

type State = "idle" | "waiting" | LocationErrorCode;

/** Finds the device after a tap, and says why when that fails. */
export function useDevicePosition(onFound: (position: DevicePosition) => void) {
  const [state, setState] = useState<State>("idle");
  const locate = async () => {
    setState("waiting");
    try {
      onFound(await getDevicePosition());
      setState("idle");
    } catch (error) {
      setState(error instanceof LocationError ? error.code : "unavailable");
    }
  };
  return { state, locate };
}
