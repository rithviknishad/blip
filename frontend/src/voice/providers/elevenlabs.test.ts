/** The adapter against a server and a microphone that the test plays itself. */
import type { VoiceSession } from "@/types/voice/voice";
import { ElevenLabsSpeechToText } from "@/voice/providers/elevenlabs";
import { VoiceError } from "@/voice/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** What `backend/blip/voice/providers/elevenlabs.py` sends. The adapter names none of these. */
const OPTIONS = {
  model_id: "scribe_v3_live",
  audio_format: "pcm_16000",
  commit_strategy: "turn_prediction",
  end_of_turn_silence_ms: 700,
  vad_silence_threshold_secs: 1.2,
  multilang_mode: true,
  language_code: "en",
  secondary_languages: ["ml"],
  no_verbatim: true,
  keyterms: ["Harbour ferry jetty", "the jetty & co"],
};

const sessionWith = (token: string): VoiceSession => ({
  provider: "elevenlabs",
  token,
  expires_at: "2026-12-28T01:05:00Z",
  max_seconds: 180,
  options: OPTIONS,
});

const microphone = vi.hoisted(() => ({
  open: vi.fn(),
  close: vi.fn(),
  hear: (_chunk: Int16Array) => {},
  loud: (_level: number) => {},
}));
vi.mock("@/voice/audio", () => ({
  SAMPLE_RATE: 16_000,
  openMicrophone: microphone.open,
}));

/** One connection, as the server sees it. */
let connections: FakeSocket[];
class FakeSocket {
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly address: URL;
  readonly got: { audio_base_64: string; commit: boolean }[] = [];
  closed = false;

  constructor(address: URL | string) {
    this.address = new URL(address);
    connections.push(this);
  }
  send(data: string) {
    if (this.closed) throw new Error("The socket is closed.");
    this.got.push(JSON.parse(data));
  }
  close() {
    this.closed = true;
  }

  say(message_type: string, more: object = {}) {
    this.onmessage?.({ data: JSON.stringify({ message_type, ...more }) });
  }
  drop() {
    this.closed = true;
    this.onclose?.();
  }
  /** The first sample of each piece of sound, and "commit" for an empty one. */
  get sound() {
    return this.got.map(({ audio_base_64: audio, commit }) => {
      const bytes = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
      return commit ? "commit" : new Int16Array(bytes.buffer)[0];
    });
  }
}

const newSession = vi.fn<() => Promise<VoiceSession>>();
let heard: string[];
let errors: VoiceError[];
let speech: ElevenLabsSpeechToText;
const handlers = {
  onPartial: (text: string) => heard.push(`... ${text}`),
  onFinal: (text: string) => heard.push(text),
  onLevel: (level: number) => heard.push(`level ${level}`),
  onError: (error: VoiceError) => errors.push(error),
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
  connections = [];
  heard = [];
  errors = [];
  microphone.close.mockReset();
  microphone.open.mockReset().mockImplementation(async (hear, loud) => {
    Object.assign(microphone, { hear, loud });
    return { sampleRate: 16_000, close: microphone.close };
  });
  newSession.mockReset().mockResolvedValue(sessionWith("second-token"));
  speech = new ElevenLabsSpeechToText(newSession);
});
afterEach(() => vi.unstubAllGlobals());

const chunk = (value: number) => new Int16Array(1_600).fill(value);
const talk = (...values: number[]) =>
  values.forEach((value) => microphone.hear(chunk(value)));
/** Lets what is awaited go on, without any time passing. */
const settle = () => vi.advanceTimersByTimeAsync(0);
async function listen() {
  await speech.start(sessionWith("first-token"), handlers);
  connections[0].say("session_started");
  return connections[0];
}
async function isDone(promise: Promise<void>) {
  let done = false;
  void promise.then(() => (done = true));
  await settle();
  return done;
}

describe("the connection", () => {
  it("has the token and every option in its address, a list by repeating its name", async () => {
    const { address } = await listen();
    expect(address.origin + address.pathname).toBe(
      "wss://api.elevenlabs.io/v1/speech-to-text/realtime",
    );
    expect([...address.searchParams]).toEqual([
      ["token", "first-token"],
      ["model_id", "scribe_v3_live"],
      ["audio_format", "pcm_16000"],
      ["commit_strategy", "turn_prediction"],
      ["end_of_turn_silence_ms", "700"],
      ["vad_silence_threshold_secs", "1.2"],
      ["multilang_mode", "true"],
      ["language_code", "en"],
      ["secondary_languages", "ml"],
      ["no_verbatim", "true"],
      ["keyterms", "Harbour ferry jetty"],
      ["keyterms", "the jetty & co"],
    ]);
  });

  it("waits for a session that is on its way, and loses nothing of what is said", async () => {
    let arrive!: (session: VoiceSession) => void;
    const coming = new Promise<VoiceSession>((resolve) => (arrive = resolve));
    const started = speech.start(coming, handlers);
    expect(microphone.open).toHaveBeenCalledOnce();
    await settle();
    talk(1, 2);
    expect(connections).toHaveLength(0);
    arrive(sessionWith("first-token"));
    await started;
    connections[0].say("session_started");
    expect(connections[0].got).toHaveLength(2);
  });

  it("closes the microphone when there is no session", async () => {
    const refused = Promise.reject(new Error("no more money"));
    await expect(speech.start(refused, handlers)).rejects.toMatchObject({
      code: "network",
    });
    expect(microphone.close).toHaveBeenCalledOnce();
    expect(connections).toHaveLength(0);
  });

  it("stays closed when it was cancelled before the session came", async () => {
    let arrive!: (session: VoiceSession) => void;
    const started = speech.start(
      new Promise<VoiceSession>((resolve) => (arrive = resolve)),
      handlers,
    );
    await settle();
    speech.cancel();
    arrive(sessionWith("first-token"));
    await started;
    expect(connections).toHaveLength(0);
    expect(microphone.close).toHaveBeenCalled();
  });

  it("opens after the microphone, which is asked for in the tap itself", async () => {
    const started = speech.start(sessionWith("first-token"), handlers);
    expect(microphone.open).toHaveBeenCalledOnce();
    expect(connections).toHaveLength(0);
    await started;
    expect(connections).toHaveLength(1);
  });

  it("is not made when the microphone is refused", async () => {
    const refused = new VoiceError("permission_denied");
    microphone.open.mockRejectedValue(refused);
    await expect(
      speech.start(sessionWith("first-token"), handlers),
    ).rejects.toBe(refused);
    expect(connections).toHaveLength(0);
    await speech.stop();
  });
});

describe("the sound", () => {
  it("is kept until the session has started, and then sent in order", async () => {
    await speech.start(sessionWith("first-token"), handlers);
    const [server] = connections;
    talk(1, 2, 3);
    expect(server.got).toEqual([]);
    server.say("session_started");
    talk(4);
    expect(server.sound).toEqual([1, 2, 3, 4]);
  });

  it("goes out in the form the service wants", async () => {
    const server = await listen();
    microphone.hear(Int16Array.of(1, -2));
    expect(server.got).toEqual([
      {
        message_type: "input_audio_chunk",
        audio_base_64: btoa("\x01\x00\xfe\xff"),
        commit: false,
        sample_rate: 16_000,
      },
    ]);
  });

  it("gives its loudness", async () => {
    await listen();
    microphone.loud(0.4);
    expect(heard).toEqual(["level 0.4"]);
  });
});

describe("the words", () => {
  it("come with everything finished so far, and each sentence once", async () => {
    const server = await listen();
    server.say("partial_transcript", { text: "Plant" });
    server.say("partial_transcript", { text: "Plant seeds " });
    server.say("committed_transcript", { text: " Plant seeds." });
    server.say("partial_transcript", { text: "And" });
    server.say("committed_transcript", { text: "And call." });
    expect(heard).toEqual([
      "... Plant",
      "... Plant seeds",
      "Plant seeds.",
      "... Plant seeds. And",
      "And call.",
    ]);
  });

  it("ignores an empty sentence, and messages it does not know", async () => {
    const server = await listen();
    server.say("committed_transcript", { text: " " });
    server.say("eager_end_of_turn", { text: "Plant", turn_probability: 0.6 });
    server.say("turn_resumed", { text: "Plant" });
    server.say("warning", { warning: "slow" });
    for (const data of ["no json", "null", "[]"]) server.onmessage?.({ data });
    expect(heard).toEqual([]);
    expect(errors).toEqual([]);
  });
});

describe("stop", () => {
  it("closes the microphone, asks for the last text and waits for it", async () => {
    const server = await listen();
    talk(1);
    const stopped = speech.stop();
    expect(microphone.close).toHaveBeenCalledOnce();
    expect(server.sound).toEqual([1, "commit"]);
    expect(server.got[1].audio_base_64).toBe("");
    expect(await isDone(stopped)).toBe(false);
    server.say("committed_transcript", { text: "Plant seeds." });
    await stopped;
    expect(heard).toEqual(["Plant seeds."]);
    expect(server.closed).toBe(true);
  });

  it("waits at most 1.5 seconds", async () => {
    const server = await listen();
    const stopped = speech.stop();
    await vi.advanceTimersByTimeAsync(1_499);
    expect(await isDone(stopped)).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await isDone(stopped)).toBe(true);
    expect(server.closed).toBe(true);
    expect([heard, errors]).toEqual([[], []]);
  });

  it.each(["committed_transcript", "commit_throttled"])(
    "is no error when nothing was left to finish: %s",
    async (type) => {
      const server = await listen();
      const stopped = speech.stop();
      server.say(type, type === "commit_throttled" ? { error: "short" } : {});
      await stopped;
      expect([heard, errors]).toEqual([[], []]);
    },
  );

  it("still sends what was said before the session had started", async () => {
    await speech.start(sessionWith("first-token"), handlers);
    const [server] = connections;
    talk(1, 2);
    const stopped = speech.stop();
    server.say("session_started");
    expect(server.sound).toEqual([1, 2, "commit"]);
    server.say("committed_transcript", { text: "Plant seeds." });
    await stopped;
    expect(heard).toEqual(["Plant seeds."]);
  });

  it("does not wait twice, and may come before anything has opened", async () => {
    await speech.stop();
    const started = speech.start(sessionWith("first-token"), handlers);
    await speech.stop();
    await started;
    expect(microphone.close).toHaveBeenCalledOnce();
    expect(connections).toHaveLength(0);

    await speech.start(sessionWith("third-token"), handlers);
    const both = Promise.all([speech.stop(), speech.stop()]);
    await vi.advanceTimersByTimeAsync(1_500);
    await both;
  });

  it("happens by itself at the time limit", async () => {
    const server = await listen();
    await vi.advanceTimersByTimeAsync(179_999);
    expect(microphone.close).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(microphone.close).toHaveBeenCalledOnce();
    expect(server.sound).toEqual(["commit"]);
    server.say("committed_transcript", { text: "Plant seeds." });
    expect(heard).toEqual(["Plant seeds."]);
    expect(server.closed).toBe(true);
    expect(errors).toEqual([]);
  });
});

describe("cancel", () => {
  it("closes at once and calls nothing afterwards", async () => {
    const server = await listen();
    speech.cancel();
    expect(microphone.close).toHaveBeenCalledOnce();
    expect(server.closed).toBe(true);
    expect(server.got).toEqual([]);
    server.say("committed_transcript", { text: "Plant seeds." });
    server.drop();
    await vi.advanceTimersByTimeAsync(200_000);
    expect([heard, errors]).toEqual([[], []]);
    expect(newSession).not.toHaveBeenCalled();
  });

  it("wins over a microphone, or a new session, that is on its way", async () => {
    const started = speech.start(sessionWith("first-token"), handlers);
    speech.cancel();
    await started;
    expect(connections).toHaveLength(0);

    const server = await listen();
    server.drop();
    speech.cancel();
    await settle();
    expect(connections).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  it("ends a stop that is waiting, and is part of a new start", async () => {
    const server = await listen();
    const stopped = speech.stop();
    speech.cancel();
    expect(await isDone(stopped)).toBe(true);
    expect(server.closed).toBe(true);

    await speech.start(sessionWith("third-token"), handlers);
    await speech.start(sessionWith("fourth-token"), handlers);
    expect(connections.map(({ closed }) => closed)).toEqual([
      true,
      true,
      false,
    ]);
  });
});

describe("an error of the service", () => {
  it.each([
    ["auth_error", "session_expired"],
    ["session_time_limit_exceeded", "session_expired"],
    ["quota_exceeded", "provider"],
    ["commit_throttled", "provider"],
    ["something_new", "provider"],
  ])("%s ends the session as %s", async (type, code) => {
    const server = await listen();
    server.say(type, { error: "no" });
    server.drop();
    await settle();
    expect(errors.map((error) => error.code)).toEqual([code]);
    expect(errors[0]).toBeInstanceOf(VoiceError);
    expect(server.closed).toBe(true);
    expect(microphone.close).toHaveBeenCalledOnce();
    expect(newSession).not.toHaveBeenCalled();
    await speech.stop();
  });
});

describe("a lost connection", () => {
  it("is made again once, and the unfinished sentence is said again", async () => {
    const first = await listen();
    talk(1, 2);
    first.say("committed_transcript", { text: "Plant seeds." });
    talk(3, 4);
    first.say("partial_transcript", { text: "And" });
    first.drop();
    talk(5);
    await settle();
    expect(newSession).toHaveBeenCalledOnce();
    talk(6);

    const second = connections[1];
    expect(second.address.searchParams.get("token")).toBe("second-token");
    expect(second.got).toEqual([]);
    second.say("session_started");
    talk(7);
    expect(second.sound).toEqual([3, 4, 5, 6, 7]);
    second.say("partial_transcript", { text: "And call" });
    second.say("committed_transcript", { text: "And call." });
    expect(heard).toEqual([
      "Plant seeds.",
      "... Plant seeds. And",
      "... Plant seeds. And call",
      "And call.",
    ]);
    expect(errors).toEqual([]);
    expect(microphone.open).toHaveBeenCalledOnce();
  });

  it("keeps at most 30 seconds of sound", async () => {
    const first = await listen();
    first.drop();
    await settle();
    for (let i = 1; i <= 310; i++) talk(i);
    connections[1].say("session_started");
    const { sound } = connections[1];
    expect([sound.length, sound[0], sound[299]]).toEqual([300, 11, 310]);
  });

  it("is an error the second time", async () => {
    (await listen()).drop();
    await settle();
    connections[1].say("session_started");
    connections[1].drop();
    await settle();
    expect(errors.map(({ code }) => code)).toEqual(["network"]);
    expect(newSession).toHaveBeenCalledOnce();
    expect(connections).toHaveLength(2);
    expect(microphone.close).toHaveBeenCalledOnce();
  });

  it("is an error when there is no new session", async () => {
    newSession.mockRejectedValue(new Error("offline"));
    (await listen()).drop();
    await settle();
    expect(errors.map(({ code }) => code)).toEqual(["network"]);
  });

  it("does not lose the last sentence while stopping", async () => {
    const first = await listen();
    talk(1);
    const stopped = speech.stop();
    first.drop();
    await settle();
    connections[1].say("session_started");
    expect(connections[1].sound).toEqual([1, "commit"]);
    connections[1].say("committed_transcript", { text: "Plant seeds." });
    await stopped;
    expect(heard).toEqual(["Plant seeds."]);
  });
});

it("never logs a word, a token or an address", async () => {
  const methods = ["log", "info", "warn", "error", "debug"] as const;
  const logs = methods.map((method) => vi.spyOn(console, method));
  const first = await listen();
  first.say("partial_transcript", { text: "Plant seeds" });
  first.onmessage?.({ data: "Plant seeds, broken" });
  first.drop();
  await settle();
  connections[1].say("auth_error", { error: "second-token" });
  logs.forEach((log) => expect(log).not.toHaveBeenCalled());
  // The error goes to the screen, so it holds none of these either.
  expect(`${errors[0].message} ${String(errors[0].cause)}`).toBe(
    "session_expired undefined",
  );
});
