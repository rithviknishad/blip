/**
 * Plays the sounds of Blip, and shakes the phone where it can.
 *
 * - Never before the first tap of the visit, because browsers forbid it.
 * - One at a time. A new one ends the one before it, and the same one does not begin
 *   again.
 * - Nothing while Blip listens or talks: the microphone would hear it.
 *
 * A browser that refuses is no error. Then it is quiet.
 */
import { canVibrate, soundOnAtom, vibrationOnAtom } from "@/sound/settings";
import { schedule, SOUNDS, type SoundName } from "@/sound/sounds";
import { holdAudio } from "@/voice/audio/context";
import { isTalkingAtom } from "@/voice/conversation/voiceAtom";
import { getDefaultStore } from "jotai";

/** A sound that comes later than this belongs to nothing any more. */
const LATE_MS = 400;
/** The time that the sound card needs, so that the start is not cut off. Seconds. */
const AHEAD = 0.02;
/** It fades out over this time when it has to stop. */
const FADE_MS = 40;

interface Playing {
  name: SoundName;
  stop: AbortController;
}

const store = getDefaultStore();
let tapped = false;
/** The sound of now. Null when it is quiet. */
let current: Playing | null = null;

const after = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Whether the context runs in time. A refusal can also be silence for ever. */
async function isRunning(context: AudioContext) {
  if (context.state !== "running")
    await Promise.race([
      context.resume().catch(() => undefined),
      after(LATE_MS),
    ]);
  return context.state === "running";
}

/** Until it was heard, or has to stop: I talk, a call comes, the phone is locked. */
const heard = (context: AudioContext, seconds: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(done, (AHEAD + seconds) * 1000);
    const onChange = () => context.state !== "running" && done();
    context.addEventListener("statechange", onChange);
    signal.addEventListener("abort", done);
    function done() {
      clearTimeout(timer);
      context.removeEventListener("statechange", onChange);
      resolve();
    }
  });

async function sound(name: SoundName, signal: AbortSignal) {
  // Nothing is awaited before this: iOS opens the context only in the tap itself.
  const { context, release } = holdAudio();
  const out = context.createGain();
  try {
    if (!(await isRunning(context)) || signal.aborted) return;
    out.connect(context.destination);
    schedule(context, name, out, context.currentTime + AHEAD);
    await heard(context, SOUNDS[name].seconds, signal);
    out.gain.setTargetAtTime(0, context.currentTime, FADE_MS / 5_000);
    await after(FADE_MS);
  } finally {
    out.disconnect();
    release();
  }
}

export async function play(name: SoundName) {
  if (!tapped || current?.name === name || store.get(isTalkingAtom)) return;
  if (store.get(vibrationOnAtom) && canVibrate())
    navigator.vibrate(SOUNDS[name].buzz);
  if (!store.get(soundOnAtom)) return;
  current?.stop.abort();
  const mine = (current = { name, stop: new AbortController() });
  await sound(name, mine.stop.signal).catch(() => undefined);
  if (current === mine) current = null;
}

/** Waits for the first tap, which opens the way. Returns how to stop. */
export function startSounds() {
  const onTap = () => {
    if (navigator.userActivation?.hasBeenActive === false) return;
    tapped = true;
    stopWaiting();
    if (!store.get(soundOnAtom)) return;
    try {
      const { context, release } = holdAudio();
      void isRunning(context).then(release);
    } catch {
      // No sound on this device.
    }
  };
  const stopWaiting = () => {
    window.removeEventListener("click", onTap, true);
    window.removeEventListener("keydown", onTap, true);
  };
  window.addEventListener("click", onTap, true);
  window.addEventListener("keydown", onTap, true);
  const stopListening = store.sub(isTalkingAtom, () => {
    if (store.get(isTalkingAtom)) current?.stop.abort();
  });
  return () => {
    stopWaiting();
    stopListening();
  };
}
