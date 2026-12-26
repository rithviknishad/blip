import { CLOSED, type VoiceState } from "@/components/Voice/state";
import { atom } from "jotai";

/** What the voice panel shows. Only `talk.ts` changes it. */
export const voiceAtom = atom<VoiceState>(CLOSED);

export const isTalkingAtom = atom((get) => get(voiceAtom).type !== "closed");
