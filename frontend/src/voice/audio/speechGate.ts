export interface SpeechGate {
  /** Takes the loudness of each chunk. True as soon as someone is really talking. */
  push(level: number): boolean;
  reset(): void;
}

/**
 * Tells talking from a cough or a door: several loud chunks in a row. It stays open
 * until `reset`.
 */
export function createSpeechGate({
  threshold = 0.12,
  chunks = 3,
} = {}): SpeechGate {
  let loud = 0;
  return {
    push: (level) => {
      if (loud < chunks) loud = level > threshold ? loud + 1 : 0;
      return loud >= chunks;
    },
    reset: () => {
      loud = 0;
    },
  };
}
