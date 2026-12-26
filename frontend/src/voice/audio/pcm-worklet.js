/* global AudioWorkletProcessor, registerProcessor, sampleRate */
import { createResampler } from "@/voice/audio/resample.js";

/** Runs on the audio thread. Any message to it ends it. */
class PcmWorklet extends AudioWorkletProcessor {
  constructor() {
    super();
    this.open = true;
    this.port.onmessage = () => (this.open = false);
    this.take = createResampler(sampleRate, (chunk) =>
      this.port.postMessage(chunk, [chunk.buffer]),
    );
  }

  process([[samples]]) {
    if (samples) this.take(samples);
    return this.open;
  }
}

registerProcessor("pcm", PcmWorklet);
