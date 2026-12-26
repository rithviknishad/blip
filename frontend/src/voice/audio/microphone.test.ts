/** What a browser test cannot show: refusals, a call, and the order after a tap. */
import type { openMicrophone as Open } from "@/voice/audio/microphone";
import { type VoiceError } from "@/voice/types";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const tracks = [{ stop: vi.fn() }, { stop: vi.fn() }];
let ask: ReturnType<typeof vi.fn>;
let addModule: ReturnType<typeof vi.fn>;
let contexts: FakeContext[];
let worklet: FakeWorklet;
let openMicrophone: typeof Open;

class FakeContext extends EventTarget {
  state = "running";
  destination = {};
  audioWorklet = { addModule };
  resume = vi.fn(async () => this.turn("running"));
  suspend = vi.fn(async () => this.turn("suspended"));
  close = vi.fn(async () => undefined);
  constructor() {
    super();
    contexts.push(this);
  }
  turn(state: string) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
  createMediaStreamSource = () => ({
    connect: (next: unknown) => next,
    disconnect: vi.fn(),
  });
}

class FakeWorklet {
  port = {
    onmessage: null as ((event: { data: Int16Array }) => void) | null,
    postMessage: vi.fn(),
  };
  connect = vi.fn();
  disconnect = vi.fn();
  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    worklet = this;
  }
}

beforeEach(async () => {
  contexts = [];
  tracks.forEach(({ stop }) => stop.mockClear());
  ask = vi.fn(async () => ({ getTracks: () => tracks }));
  addModule = vi.fn(async () => undefined);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: ask } });
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("AudioWorkletNode", FakeWorklet);
  // The context is kept in the module, so each test gets a new module.
  vi.resetModules();
  ({ openMicrophone } = await import("@/voice/audio/microphone"));
});
afterEach(() => vi.unstubAllGlobals());

const nothing = () => undefined;
const codeOf = (promise: Promise<unknown>) =>
  promise.then(nothing, (error: VoiceError) => [error.name, error.code]);

it("asks for the microphone in the tap itself, before anything is awaited", () => {
  void openMicrophone(nothing);
  expect(ask).toHaveBeenCalledExactlyOnceWith({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  });
});

it.each([
  ["NotAllowedError", "permission_denied"],
  ["NotFoundError", "no_microphone"],
  ["NotReadableError", "no_microphone"],
])("turns %s into %s", async (name, code) => {
  ask.mockRejectedValue(new DOMException("", name));
  expect(await codeOf(openMicrophone(nothing))).toEqual(["VoiceError", code]);
});

it("hands on the sound with its loudness, until it is closed", async () => {
  const chunks: Int16Array[] = [];
  const levels: number[] = [];
  const microphone = await openMicrophone(
    (chunk) => chunks.push(chunk),
    (level) => levels.push(level),
  );
  expect(microphone.sampleRate).toBe(16_000);
  const hear = worklet.port.onmessage!;
  const quiet = new Int16Array(1_600).fill(3_277);
  hear({ data: quiet });
  hear({ data: new Int16Array(1_600) });
  hear({ data: new Int16Array(1_600).fill(32_767) });
  expect(chunks).toHaveLength(3);
  expect(chunks[0]).toBe(quiet);
  expect(levels[0]).toBeCloseTo(0.6);
  expect(levels.slice(1)).toEqual([0, 1]);

  microphone.close();
  expect(worklet.port.onmessage).toBeNull();
  tracks.forEach(({ stop }) => expect(stop).toHaveBeenCalledOnce());
});

it("uses one audio context, and wakes it after a rest or a call", async () => {
  const first = await openMicrophone(nothing);
  const [context] = contexts;
  context.turn("interrupted");
  expect(context.state).toBe("running");
  first.close();
  expect(context.state).toBe("suspended");

  await openMicrophone(nothing);
  expect(context.state).toBe("running");
  expect(contexts).toHaveLength(1);
  expect(addModule).toHaveBeenCalledOnce();
});

it("closes the microphone when its code does not load, and tries again", async () => {
  addModule.mockRejectedValueOnce(new DOMException("", "AbortError"));
  expect(await codeOf(openMicrophone(nothing))).toEqual([
    "VoiceError",
    "network",
  ]);
  tracks.forEach(({ stop }) => expect(stop).toHaveBeenCalledOnce());
  await openMicrophone(nothing);
  expect(contexts).toHaveLength(2);
});
