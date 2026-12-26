import { VoiceError, type SpeechPlayer } from "@/voice/types";

export interface UnlockablePlayer extends SpeechPlayer {
  /** Call it from a tap. iOS then allows sound that starts later, without one. */
  unlock(): void;
}

/** 50 ms of silence, as a WAV file. */
function silence() {
  const rate = 8_000;
  const samples = rate / 20;
  const file = new DataView(new ArrayBuffer(44 + samples));
  const text = (at: number, value: string) =>
    [...value].forEach((c, i) => file.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  file.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  file.setUint32(16, 16, true);
  file.setUint16(20, 1, true); // PCM
  file.setUint16(22, 1, true); // mono
  file.setUint32(24, rate, true);
  file.setUint32(28, rate, true);
  file.setUint16(32, 1, true);
  file.setUint16(34, 8, true); // bits
  text(36, "data");
  file.setUint32(40, samples, true);
  new Uint8Array(file.buffer, 44).fill(128);
  return new Blob([file.buffer], { type: "audio/wav" });
}

/**
 * Plays one sound at a time, always with the same element: iOS unlocks an element,
 * not the page. `play` throws a VoiceError when the sound cannot be played.
 */
export function createPlayer(): UnlockablePlayer {
  const element = new Audio();
  /** Ends the sound of now, if there is one. */
  let end: ((error?: unknown) => void) | null = null;
  let playing = false;

  function start(sound: Blob) {
    end?.();
    const url = URL.createObjectURL(sound);
    return new Promise<void>((resolve, reject) => {
      const finish = (error?: unknown) => {
        // Pausing makes the element report the old sound once more.
        if (end !== finish) return;
        end = null;
        playing = false;
        element.onended = element.onerror = null;
        element.pause();
        element.removeAttribute("src");
        element.load();
        URL.revokeObjectURL(url);
        if (error) reject(new VoiceError("provider", error));
        else resolve();
      };
      end = finish;
      element.onended = () => finish();
      element.onerror = () => finish(element.error ?? new Error("audio"));
      element.src = url;
      element.play().catch(finish);
    });
  }

  return {
    unlock: () => {
      if (!end) start(silence()).catch(() => undefined);
    },
    play: (audio) => {
      const ended = start(audio);
      playing = true;
      return ended;
    },
    stop: () => end?.(),
    get playing() {
      return playing;
    },
  };
}
