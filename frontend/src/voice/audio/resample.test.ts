import {
  CHUNK_SAMPLES,
  createResampler,
  SAMPLE_RATE,
} from "@/voice/audio/resample";
import { describe, expect, it } from "vitest";

const SECONDS = 2;
/** What the browser hands to the audio thread at once. */
const BLOCK = 128;

function sine(rate: number, hertz: number) {
  return Float32Array.from(
    { length: rate * SECONDS },
    (_, i) => 0.5 * Math.sin((2 * Math.PI * hertz * i) / rate),
  );
}

function resample(rate: number, sound: Float32Array, block = BLOCK) {
  const chunks: Int16Array[] = [];
  const take = createResampler(rate, (chunk) => chunks.push(chunk));
  for (let at = 0; at < sound.length; at += block)
    take(sound.subarray(at, at + block));
  return chunks;
}

/** From the times at which the wave goes up through zero. */
function frequency(sound: number[]) {
  const ups = sound.flatMap((value, i) =>
    i > 0 && sound[i - 1] < 0 && value >= 0
      ? [i - value / (value - sound[i - 1])]
      : [],
  );
  return ((ups.length - 1) * SAMPLE_RATE) / (ups[ups.length - 1] - ups[0]);
}

describe("createResampler", () => {
  it.each([48_000, 44_100, 24_000])(
    "keeps the pitch and the length of a sound from %i Hz",
    (rate) => {
      const chunks = resample(rate, sine(rate, 440));
      expect(chunks.every(({ length }) => length === CHUNK_SAMPLES)).toBe(true);
      const samples = chunks.flatMap((chunk) => [...chunk]);
      expect(Math.abs(frequency(samples) - 440)).toBeLessThan(4.4);
      const lost = SECONDS * SAMPLE_RATE - samples.length;
      expect(Math.abs(lost)).toBeLessThanOrEqual(CHUNK_SAMPLES);
      const loudest = Math.max(...samples) / 32_767;
      expect(loudest).toBeGreaterThan(0.48);
      expect(loudest).toBeLessThanOrEqual(0.5);
    },
  );

  it("gives the same chunks whatever the length of the pieces", () => {
    const sound = sine(44_100, 440);
    expect(resample(44_100, sound, 1_000)).toEqual(resample(44_100, sound));
  });

  it("keeps too loud sound inside the range", () => {
    const loud = Float32Array.from({ length: 9_600 }, (_, i) =>
      i < 4_800 ? 1.5 : -1.5,
    );
    const [up, down] = resample(48_000, loud);
    expect(new Set(up)).toEqual(new Set([32_767]));
    expect(new Set(down)).toEqual(new Set([-32_767]));
  });
});
