import type { SpeakRequest, VoiceSession } from "@/types/voice/voice";
import { Type } from "@/Utils/request/types";

export default {
  session: {
    path: "/api/v1/voice/session/",
    method: "POST",
    TRes: Type<VoiceSession>(),
  },
  /** Returns audio, so the response is a Blob. */
  speak: {
    path: "/api/v1/voice/speak/",
    method: "POST",
    TBody: Type<SpeakRequest>(),
    TRes: Type<Blob>(),
  },
} as const;
