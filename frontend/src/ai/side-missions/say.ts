import {
  directorAtom,
  lineShownAtAtom,
} from "@/components/Director/useDirector";
import { getDefaultStore } from "jotai";

/** Where Blip always speaks, under the objective. Null takes the line away. */
export function say(line: string | null) {
  const store = getDefaultStore();
  store.set(directorAtom, (state) => ({ ...state, line }));
  store.set(lineShownAtAtom, line === null ? null : Date.now());
}
