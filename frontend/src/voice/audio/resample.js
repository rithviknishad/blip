/**
 * Brings sound from the rate of the device to the one that speech-to-text takes.
 * Plain JavaScript in a file of its own, because the audio thread of the browser
 * runs it too.
 */
export const SAMPLE_RATE = 16_000;
/** 100 ms of sound. */
export const CHUNK_SAMPLES = 1_600;

const toInt16 = (value) =>
  Math.round(Math.max(-1, Math.min(1, value)) * 32_767);

/**
 * Takes sound in pieces of any length, and hands it on in chunks of 100 ms. Each
 * new sample is the average of the old ones that fall into it, and an old one on
 * the edge counts for both sides.
 */
export function createResampler(deviceRate, onChunk) {
  const step = deviceRate / SAMPLE_RATE;
  let chunk = new Int16Array(CHUNK_SAMPLES);
  let filled = 0;
  let sum = 0;
  let missing = step;

  return (samples) => {
    for (const sample of samples) {
      let left = 1;
      while (left >= missing) {
        chunk[filled++] = toInt16((sum + sample * missing) / step);
        left -= missing;
        sum = 0;
        missing = step;
        if (filled < CHUNK_SAMPLES) continue;
        onChunk(chunk);
        chunk = new Int16Array(CHUNK_SAMPLES);
        filled = 0;
      }
      sum += sample * left;
      missing -= left;
    }
  };
}
