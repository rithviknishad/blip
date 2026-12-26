export const SAMPLE_RATE: 16_000;
export const CHUNK_SAMPLES: 1_600;
export function createResampler(
  deviceRate: number,
  onChunk: (chunk: Int16Array<ArrayBuffer>) => void,
): (samples: Float32Array) => void;
