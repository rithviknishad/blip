import { STORAGE_KEYS } from "@/lib/storage";
import { atomWithStorage } from "jotai/utils";

/** "Open the map in 2D". */
export const startFlatAtom = atomWithStorage(
  STORAGE_KEYS.startFlat,
  false,
  undefined,
  { getOnInit: true },
);

/** "Use AI". Off means that the app never calls an `ai/` or `voice/` route. */
export const aiOnAtom = atomWithStorage(STORAGE_KEYS.aiOn, true, undefined, {
  getOnInit: true,
});
