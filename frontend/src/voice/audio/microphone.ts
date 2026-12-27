import { dropAudio, holdAudio, wake } from "@/voice/audio/context";
import workletUrl from "@/voice/audio/pcm-worklet.js?worker&url";
import { SAMPLE_RATE } from "@/voice/audio/resample";
import { VoiceError } from "@/voice/types";

export interface Microphone {
  sampleRate: typeof SAMPLE_RATE;
  close: () => void;
}

/** The code of the audio thread. A context loads it once. */
const loaded = new WeakMap<AudioContext, Promise<void>>();

function loadWorklet(context: AudioContext) {
  const before = loaded.get(context);
  if (before) return before;
  const ready = context.audioWorklet.addModule(workletUrl);
  // It doesn't try again itself, so the next tap gets another context.
  ready.catch(() => dropAudio(context));
  loaded.set(context, ready);
  return ready;
}

/** From 0 to 1. Speech is far from the loudest possible sound, so it is raised. */
function loudness(chunk: Int16Array) {
  const squares = chunk.reduce((sum, value) => sum + (value / 32_768) ** 2, 0);
  return Math.min(1, Math.sqrt(squares / chunk.length) * 6);
}

/**
 * Opens the microphone and hands on its sound, 100 ms at a time. Call it straight
 * from a tap: iOS refuses the microphone when anything was awaited before.
 */
export async function openMicrophone(
  onChunk: (pcm: Int16Array) => void,
  onLevel?: (level: number) => void,
): Promise<Microphone> {
  // Started in the tap too, but not awaited yet.
  const { context, release } = holdAudio();
  const ready = loadWorklet(context);

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
  } catch (error) {
    release();
    const denied = (error as Error).name === "NotAllowedError";
    throw new VoiceError(denied ? "permission_denied" : "no_microphone", error);
  }
  const stopTracks = () => stream.getTracks().forEach((track) => track.stop());

  try {
    await ready;
  } catch (error) {
    stopTracks();
    release();
    throw new VoiceError("network", error);
  }

  const source = context.createMediaStreamSource(stream);
  const worklet = new AudioWorkletNode(context, "pcm", {
    channelCount: 1,
    channelCountMode: "explicit",
  });
  worklet.port.onmessage = ({ data }: MessageEvent<Int16Array>) => {
    onChunk(data);
    onLevel?.(loudness(data));
  };
  // Safari runs only what leads to the speaker. What the worklet plays is silence.
  source.connect(worklet).connect(context.destination);
  const stayAwake = () => wake(context);
  context.addEventListener("statechange", stayAwake);
  stayAwake();

  return {
    sampleRate: SAMPLE_RATE,
    close: () => {
      stopTracks();
      context.removeEventListener("statechange", stayAwake);
      worklet.port.onmessage = null;
      worklet.port.postMessage("close");
      source.disconnect();
      worklet.disconnect();
      release();
    },
  };
}
