/** A browser allows only a few of these, so the whole app uses the same one. */
let shared: AudioContext | null = null;
/** The microphone and the sounds that need it now. */
let holders = 0;

/** It stops by itself in the background, and on iOS for a call. */
export function wake(context: AudioContext) {
  if (context.state === "running" || context.state === "closed") return;
  context.resume().catch(() => undefined);
}

/**
 * Wakes the context. Once nobody holds it any more it rests, until the next time.
 * The first time has to be in a tap: iOS allows it only there.
 */
export function holdAudio(): { context: AudioContext; release: () => void } {
  const context = (shared ??= new AudioContext());
  holders++;
  wake(context);
  let isHeld = true;
  const release = () => {
    if (!isHeld) return;
    isHeld = false;
    holders--;
    if (holders === 0) context.suspend().catch(() => undefined);
  };
  return { context, release };
}

/** For one that is of no use any more. The next one to ask gets a new one. */
export function dropAudio(context: AudioContext) {
  if (shared === context) shared = null;
  void context.close();
}
