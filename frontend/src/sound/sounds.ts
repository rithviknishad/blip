/**
 * The five sounds of Blip, made of soft round tones. There is no file: each one is
 * a few notes, like a small wooden bar that is tapped, with the high part taken off.
 * `tests/journeys/together.spec.ts` measures how long, how loud and how soft they are.
 */
export const SOUND_NAMES = [
  "added",
  "started",
  "complete",
  "area",
  "wrong",
] as const;
export type SoundName = (typeof SOUND_NAMES)[number];

interface Note {
  /** Seconds after the sound begins. */
  at: number;
  /** Hertz. With `from` it slides down to it, as a tapped thing does. */
  hz: number;
  from?: number;
  /** How loud, from 0 to 1. */
  level: number;
  /** Seconds until it is loudest, and from there until it is gone. */
  rise: number;
  fall: number;
  /** From -1, left, to 1, right. */
  pan?: number;
}

interface Sound {
  seconds: number;
  /** What a phone does with it: milliseconds of buzzing and of rest, in turns. */
  buzz: number[];
  /** Everything above this is taken off. Hertz. */
  cutoff: number;
  /** The tones in each note: how many times as high, and how loud. */
  tones: readonly (readonly [ratio: number, share: number])[];
  notes: readonly Note[];
}

const WOOD = [
  [1, 1],
  [2, 0.16],
  [3.9, 0.05],
] as const;
/** Two tones beside each other swell and fade a little: a shimmer. */
const AIR = [
  [1, 1],
  [1.008, 0.6],
  [2.003, 0.12],
] as const;

export const SOUNDS: Record<SoundName, Sound> = {
  /** One gentle tap. */
  added: {
    seconds: 0.2,
    buzz: [10],
    cutoff: 2200,
    tones: WOOD,
    notes: [
      { at: 0, hz: 523, from: 587, level: 0.17, rise: 0.006, fall: 0.17 },
    ],
  },
  /** Two notes, a small step up. */
  started: {
    seconds: 0.42,
    buzz: [15],
    cutoff: 2200,
    tones: WOOD,
    notes: [
      { at: 0, hz: 392, level: 0.13, rise: 0.01, fall: 0.24 },
      { at: 0.11, hz: 523, level: 0.15, rise: 0.012, fall: 0.28 },
    ],
  },
  /** Three warm notes, far apart, over a low one that stays. */
  complete: {
    seconds: 1.1,
    buzz: [20, 70, 35],
    cutoff: 2400,
    tones: WOOD,
    notes: [
      { at: 0, hz: 196, level: 0.07, rise: 0.03, fall: 1.0 },
      { at: 0, hz: 392, level: 0.12, rise: 0.012, fall: 0.5 },
      { at: 0.12, hz: 494, level: 0.12, rise: 0.012, fall: 0.55 },
      { at: 0.26, hz: 740, level: 0.13, rise: 0.014, fall: 0.8 },
    ],
  },
  /** Many soft notes from left to right, as the mist breaks up. */
  area: {
    seconds: 0.58,
    buzz: [12, 40, 12, 40, 24],
    cutoff: 3000,
    tones: AIR,
    notes: [
      { at: 0, hz: 294, level: 0.055, rise: 0.09, fall: 0.45, pan: 0 },
      { at: 0.03, hz: 440, level: 0.05, rise: 0.07, fall: 0.42, pan: -0.7 },
      { at: 0.08, hz: 587, level: 0.045, rise: 0.06, fall: 0.4, pan: -0.35 },
      { at: 0.13, hz: 659, level: 0.045, rise: 0.06, fall: 0.37, pan: 0.35 },
      { at: 0.18, hz: 880, level: 0.04, rise: 0.06, fall: 0.33, pan: 0.7 },
      { at: 0.23, hz: 1175, level: 0.02, rise: 0.06, fall: 0.28, pan: -0.6 },
    ],
  },
  /** Two low knocks. */
  wrong: {
    seconds: 0.3,
    buzz: [35, 60, 35],
    cutoff: 900,
    tones: WOOD,
    notes: [
      { at: 0, hz: 196, from: 247, level: 0.2, rise: 0.005, fall: 0.12 },
      { at: 0.13, hz: 165, from: 208, level: 0.2, rise: 0.005, fall: 0.15 },
    ],
  },
};

/** A tone starts and ends at nothing over this time, so that it never clicks. */
const OUT = 0.01;
/** A slide takes this long. */
const SLIDE = 0.04;
/** An exponential fall never gets to nothing. This is -60 dB. */
const FAINT = 0.001;

/** Plays it into `out`, from `at` on. Also into a context that only calculates. */
export function schedule(
  context: BaseAudioContext,
  name: SoundName,
  out: AudioNode,
  at: number,
) {
  const { cutoff, tones, notes } = SOUNDS[name];
  const soft = context.createBiquadFilter();
  soft.type = "lowpass";
  soft.frequency.value = cutoff;
  soft.Q.value = 0.5;
  soft.connect(out);

  for (const {
    at: later,
    hz,
    from = hz,
    level,
    rise,
    fall,
    pan = 0,
  } of notes) {
    const start = at + later;
    const side = context.createStereoPanner();
    side.pan.value = pan;
    side.connect(soft);
    for (const [ratio, share] of tones) {
      // The higher a tone, the sooner it is gone.
      const end = start + rise + fall / Math.sqrt(ratio);
      const tone = context.createOscillator();
      tone.frequency.setValueAtTime(from * ratio, start);
      tone.frequency.exponentialRampToValueAtTime(hz * ratio, start + SLIDE);
      const volume = context.createGain();
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(level * share, start + rise);
      volume.gain.exponentialRampToValueAtTime(
        level * share * FAINT,
        end - OUT,
      );
      volume.gain.linearRampToValueAtTime(0, end);
      tone.connect(volume).connect(side);
      tone.start(start);
      tone.stop(end);
    }
  }
}
