import type { VoiceSession } from "@/types/voice/voice";
import { openMicrophone, SAMPLE_RATE, type Microphone } from "@/voice/audio";
import {
  VoiceError,
  type SpeechToText,
  type SpeechToTextHandlers,
  type VoiceErrorCode,
} from "@/voice/types";

/** The token is part of the address, so neither may be logged. */
const ADDRESS = "wss://api.elevenlabs.io/v1/speech-to-text/realtime";
const LAST_TEXT_MS = 1_500;
/** 30 s, at 100 ms each. */
const MOST_CHUNKS = 300;
const SESSION_IS_OVER = ["auth_error", "session_time_limit_exceeded"];

interface Message {
  message_type?: string;
  text?: string;
  error?: unknown;
}

function read(data: unknown): Message {
  try {
    return (JSON.parse(String(data)) as Message | null) ?? {};
  } catch {
    return {};
  }
}

const toBase64 = (pcm: Int16Array) =>
  btoa(
    String.fromCharCode(
      ...new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength),
    ),
  );

/** One time of listening, from the tap to the end. */
class Listening {
  private readonly handlers: SpeechToTextHandlers;
  private readonly newSession: () => Promise<VoiceSession>;
  private microphone: Microphone | null = null;
  private socket: WebSocket | null = null;
  /** The server takes sound: from `session_started` until the connection ends. */
  private ready = false;
  private finished: string[] = [];
  /** The sound since the last finished sentence, for the start and for a repeat. */
  private unfinished: Int16Array[] = [];
  private lostOnce = false;
  private stopping = false;
  private ended = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private resolveDone!: () => void;
  private readonly done = new Promise<void>((resolve) => {
    this.resolveDone = resolve;
  });

  constructor(
    handlers: SpeechToTextHandlers,
    newSession: () => Promise<VoiceSession>,
  ) {
    this.handlers = handlers;
    this.newSession = newSession;
  }

  /** The microphone comes first, because it needs the tap. What it hears is kept. */
  async start(coming: VoiceSession | Promise<VoiceSession>) {
    // Without a session nobody listens. A refusal is thrown below, not lost here.
    Promise.resolve(coming).catch(() => undefined);
    const microphone = await openMicrophone(this.hear, (level) =>
      this.handlers.onLevel?.(level),
    );
    if (this.ended) return microphone.close();
    this.microphone = microphone;
    let session: VoiceSession;
    try {
      session = await coming;
    } catch (error) {
      const over = this.ended;
      this.end();
      if (over) return;
      throw new VoiceError("network", error);
    }
    if (this.ended) return;
    this.timer = setTimeout(() => this.stop(), session.max_seconds * 1_000);
    this.connect(session);
  }

  stop() {
    if (this.ended || this.stopping) return this.done;
    this.stopping = true;
    // Without a microphone, nothing was said yet.
    if (!this.microphone) this.end();
    else {
      this.microphone.close();
      this.microphone = null;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.end(), LAST_TEXT_MS);
      if (this.ready) this.send("", true);
    }
    return this.done;
  }

  /** Closes everything. No handler is called after this. */
  end() {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.timer);
    this.microphone?.close();
    if (this.socket) {
      this.socket.onmessage = this.socket.onclose = null;
      this.socket.close();
    }
    this.unfinished = [];
    this.resolveDone();
  }

  private fail(code: VoiceErrorCode, cause?: unknown) {
    if (this.ended) return;
    this.end();
    this.handlers.onError(new VoiceError(code, cause));
  }

  private readonly hear = (chunk: Int16Array) => {
    this.unfinished.push(chunk);
    if (this.unfinished.length > MOST_CHUNKS) this.unfinished.shift();
    if (this.ready) this.send(toBase64(chunk));
  };

  private send(audio: string, commit = false) {
    this.socket?.send(
      JSON.stringify({
        message_type: "input_audio_chunk",
        audio_base_64: audio,
        commit,
        sample_rate: SAMPLE_RATE,
      }),
    );
  }

  private connect({ token, options }: VoiceSession) {
    const address = new URL(ADDRESS);
    address.searchParams.append("token", token);
    for (const [name, value] of Object.entries(options))
      for (const item of [value].flat())
        address.searchParams.append(name, String(item));
    this.socket = new WebSocket(address);
    this.socket.onmessage = ({ data }) => this.receive(read(data));
    this.socket.onclose = () => void this.reconnect();
  }

  /** A token works once, so every connection needs a new session. */
  private async reconnect() {
    this.ready = false;
    if (this.lostOnce) return this.fail("network");
    this.lostOnce = true;
    try {
      const session = await this.newSession();
      if (!this.ended) this.connect(session);
    } catch (error) {
      this.fail("network", error);
    }
  }

  private receive({ message_type: type = "", text = "", error }: Message) {
    const words = text.trim();
    if (type === "session_started") {
      this.ready = true;
      for (const chunk of this.unfinished) this.send(toBase64(chunk));
      if (this.stopping) this.send("", true);
    } else if (type === "partial_transcript") {
      this.handlers.onPartial([...this.finished, words].join(" ").trim());
    } else if (type === "committed_transcript") {
      const last = this.stopping;
      if (words) {
        this.finished.push(words);
        this.unfinished = [];
        this.handlers.onFinal(words);
      }
      if (last) this.end();
    } else if (error) {
      // Nothing was said since the last sentence, so there is nothing to finish.
      if (this.stopping && type === "commit_throttled") this.end();
      else
        this.fail(
          SESSION_IS_OVER.includes(type) ? "session_expired" : "provider",
        );
    }
  }
}

export class ElevenLabsSpeechToText implements SpeechToText {
  private readonly newSession: () => Promise<VoiceSession>;
  private listening: Listening | null = null;

  /** `newSession` is asked for when the connection was lost. */
  constructor(newSession: () => Promise<VoiceSession>) {
    this.newSession = newSession;
  }

  start(
    session: VoiceSession | Promise<VoiceSession>,
    handlers: SpeechToTextHandlers,
  ) {
    this.cancel();
    this.listening = new Listening(handlers, this.newSession);
    return this.listening.start(session);
  }

  async stop() {
    await this.listening?.stop();
  }

  cancel() {
    this.listening?.end();
  }
}
