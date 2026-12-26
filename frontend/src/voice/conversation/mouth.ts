/** Blip's voice: a line becomes sound, and can be stopped at any moment. */
import type { AiStatus } from "@/types/ai/ai";
import voiceApi from "@/types/voice/voiceApi";
import { queries } from "@/Utils/request/queries";
import query from "@/Utils/request/query";
import { queryClient } from "@/Utils/request/queryClient";
import { createPlayer } from "@/voice/audio";
import type { SpeechPlayer } from "@/voice/types";

/** The most that `voice/speak/` takes. */
const LONGEST = 400;
/** The end of a sentence, but not of "St." or "Dr.". */
const SENTENCE_END = /(?<!\b(?:St|Dr|Mr|Mrs|Ms|Mt|Fr|Rd|No))[.!?]\s+(?=\S)/;

let player: SpeechPlayer | null = null;

/** iOS allows sound later only after this, straight from a tap. */
export function unlockMouth() {
  player ??= createPlayer();
  player.unlock();
}

export interface Speech {
  line: string;
  /** Resolves when it has been said, was dropped, or could not be said. */
  play(): Promise<void>;
  drop(): void;
}

/** The first sentence, and the rest. */
export function inTwo(line: string): string[] {
  const end = SENTENCE_END.exec(line);
  const at = end ? end.index + 1 : line.length;
  return [line.slice(0, at), line.slice(at)]
    .map((part) => part.trim().slice(0, LONGEST))
    .filter(Boolean);
}

/**
 * Asks for the sound now, to be played later. A sound is only played once all of
 * it is there, so the first sentence is asked for alone and is there sooner.
 * Null when there is nothing to say or no voice to say it with.
 */
export function prepareSpeech(line: string): Speech | null {
  const status = queryClient.getQueryData<AiStatus>(
    queries.aiStatus().queryKey,
  );
  if (status?.tts !== "ready" || !line.trim()) return null;

  const controller = new AbortController();
  const sounds = inTwo(line).map((text) =>
    query(voiceApi.speak, { body: { text } })({ signal: controller.signal }),
  );
  for (const sound of sounds) sound.catch(() => undefined);
  let playing = false;

  return {
    line,
    async play() {
      try {
        for (const sound of sounds) {
          const audio = await sound;
          if (controller.signal.aborted) return;
          playing = true;
          await player?.play(audio);
          playing = false;
          if (controller.signal.aborted) return;
        }
      } catch {
        playing = false; // The line is on the screen, so nothing is lost.
      }
    },
    drop() {
      controller.abort();
      if (playing) player?.stop();
    },
  };
}
