/** Pixels on each side. A power of two, so that smaller copies can be made. */
export const CLOUD_SIZE = 256;

/** A number from 0 to 1 for a point of a lattice, always the same one. */
function scatter(x: number, y: number, seed: number) {
  let hash = Math.imul(x, 374761393) + Math.imul(y, 668265263) + seed * 69069;
  hash = Math.imul(hash ^ (hash >>> 13), 1274126177);
  return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
}

const smooth = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Soft noise that repeats after `cells` cells. */
function noise(x: number, y: number, cells: number, seed: number) {
  const [left, top] = [Math.floor(x), Math.floor(y)];
  const [tx, ty] = [smooth(x - left), smooth(y - top)];
  const at = (dx: number, dy: number) =>
    scatter((left + dx) % cells, (top + dy) % cells, seed);
  const upper = at(0, 0) + (at(1, 0) - at(0, 0)) * tx;
  const lower = at(0, 1) + (at(1, 1) - at(0, 1)) * tx;
  return upper + (lower - upper) * ty;
}

/**
 * Two pictures of clouds, in red and in green. They repeat without a seam, and
 * they are made here, so there is no picture to load.
 */
export function cloudPicture() {
  const pixels = new Uint8Array(CLOUD_SIZE * CLOUD_SIZE * 2);
  for (const [channel, first] of [4, 8].entries()) {
    const values = new Float32Array(CLOUD_SIZE * CLOUD_SIZE);
    let [low, high] = [Infinity, -Infinity];
    values.forEach((_, index) => {
      const [x, y] = [index % CLOUD_SIZE, Math.floor(index / CLOUD_SIZE)];
      let value = 0;
      for (let octave = 0; octave < 4; octave++) {
        const cells = first * 2 ** octave;
        const step = cells / CLOUD_SIZE;
        value += noise(x * step, y * step, cells, octave + 7) / 2 ** octave;
      }
      values[index] = value;
      low = Math.min(low, value);
      high = Math.max(high, value);
    });
    values.forEach((value, index) => {
      pixels[index * 2 + channel] = ((value - low) / (high - low)) * 255;
    });
  }
  return pixels;
}
