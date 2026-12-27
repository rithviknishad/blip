import { STORAGE_KEYS } from "@/lib/storage";
import { atomWithStorage } from "jotai/utils";

/** "Sound". */
export const soundOnAtom = atomWithStorage(
  STORAGE_KEYS.sound,
  true,
  undefined,
  { getOnInit: true },
);

/** "Vibration". It is shown only where `canVibrate`. */
export const vibrationOnAtom = atomWithStorage(
  STORAGE_KEYS.vibration,
  true,
  undefined,
  { getOnInit: true },
);

/** No iPhone can. A computer without a touch screen says yes, but nothing moves. */
export const canVibrate = () =>
  "vibrate" in navigator && navigator.maxTouchPoints > 0;
