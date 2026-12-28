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
/** The end of the last word comes after the thumb has gone. */
const TAIL_MS = 200;
/** The last text takes 0.3 s (docs/evidence/push-to-talk). */
const LAST_TEXT_MS = 4_000;
/** For a connection that is still being made when I have finished. */
const CONNECT_MS = 8_000;
/** 100 s, at 100 ms each. More than a session allows. */
const MOST_CHUNKS = 1_000;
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

/** One time of listening, from the press to the end. */
class Listening {
  private readonly handlers: SpeechToTextHandlers;
  private readonly newSession: () => Promise<VoiceSession>;
  private microphone: Microphone | null = null;
  private socket: WebSocket | null = null;
  /** The server takes sound: from `session_started` until the connection ends. */
  private ready = false;
  /** The service finishes a part by itself about every 36 seconds. */
  private finished: string[] = [];
  /** The sound since the last finished part, for the start and for a repeat. */
  private unfinished: Int16Array[] = [];
  private lostOnce = false;
  private finishing = false;
  private ended = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private resolveDone!: (text: string) => void;
  private readonly done = new Promise<string>((resolve) => {
    this.resolveDone = resolve;
  });

  constructor(
    handlers: SpeechToTextHandlers,
    newSession: () => Promise<VoiceSession>,
  ) {
    this.handlers = handlers;
    this.newSession = newSession;
  }

  /** The microphone comes first, because it needs the press. What it hears is kept. */
  async start(coming: VoiceSession | Promise<VoiceSession>) {
    // Without a session nobody listens. A refusal is thrown below, not lost here.
    Promise.resolve(coming).catch(() => undefined);
    const microphone = await openMicrophone(this.hear, (level) =>
      this.handlers.onLevel?.(level),
    );
    if (this.ended) return microphone.close();
    this.microphone = microphone;
    this.handlers.onOpen();
    let session: VoiceSession;
    try {
      session = await coming;
    } catch (error) {
      const over = this.ended;
      this.end();
      if (over) return;
      throw new VoiceError("network", error);
    }
    if (!this.ended) this.connect(session);
  }

  finish() {
    if (this.ended || this.finishing) return this.done;
    this.finishing = true;
    // Without a microphone, nothing was said yet.
    if (!this.microphone) this.end();
    else this.timer = setTimeout(() => this.closeMicrophone(), TAIL_MS);
    return this.done;
  }

  private closeMicrophone() {
    this.microphone?.close();
    this.microphone = null;
    this.askForTheRest();
  }

  /**
   * All the sound is there. Without an answer it is an error, and the last guess is
   * not taken for one: it can be noise.
   */
  private askForTheRest() {
    if (this.ready) this.send("", true);
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => this.fail("network"),
      this.ready ? LAST_TEXT_MS : CONNECT_MS,
    );
  }

  /** Closes everything. No handler is called after this. */
  end(text = "") {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.timer);
    this.microphone?.close();
    if (this.socket) {
      this.socket.onmessage = this.socket.onclose = null;
      this.socket.close();
    }
    this.unfinished = [];
    this.resolveDone(text);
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

  /** The sound of now is over, and only its text is missing. */
  private get isWaiting() {
    return this.finishing && !this.microphone;
  }

  /** A token works once, so every connection needs a new session. */
  private async reconnect() {
    this.ready = false;
    if (this.lostOnce) return this.fail("network");
    this.lostOnce = true;
    if (this.isWaiting) this.askForTheRest();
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
      if (this.isWaiting) this.askForTheRest();
    } else if (type === "partial_transcript") {
      this.handlers.onPartial(this.with(words));
    } else if (type === "committed_transcript") {
      if (words) this.finished.push(words);
      this.unfinished = [];
      if (this.isWaiting) this.end(this.with(""));
      else if (words) this.handlers.onPartial(this.with(""));
    } else if (error) {
      // Too short for a word, so there is nothing to finish.
      if (this.isWaiting && type === "commit_throttled")
        this.end(this.with(""));
      else
        this.fail(
          SESSION_IS_OVER.includes(type) ? "session_expired" : "provider",
        );
    }
  }

  private with(words: string) {
    return [...this.finished, words].join(" ").trim();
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

  finish() {
    return this.listening?.finish() ?? Promise.resolve("");
  }

  cancel() {
    this.listening?.end();
  }
}
