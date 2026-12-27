/** When a sound comes and when not. How it sounds is measured in a real browser. */
import { CLOSED } from "@/components/Voice/state";
import type * as Player from "@/sound/play";
import { voiceAtom } from "@/voice/conversation/voiceAtom";
import { getDefaultStore } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = getDefaultStore();
/** One for each sound that went to the speaker. */
let played: { stopped: boolean }[];
let contexts: FakeContext[];
/** What the browser does when it is asked to wake up. */
let answer: "running" | "refused" | "silent";
let vibrate: ReturnType<typeof vi.fn>;
let player: typeof Player;
let stop: () => void;

const parameter = () => ({
  value: 0,
  setValueAtTime: vi.fn(),
  linearRampToValueAtTime: vi.fn(),
  exponentialRampToValueAtTime: vi.fn(),
  setTargetAtTime: vi.fn(),
});
const node = (more: object = {}) => ({
  connect: vi.fn((next: unknown) => next),
  disconnect: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
  gain: parameter(),
  frequency: parameter(),
  Q: parameter(),
  pan: parameter(),
  ...more,
});

class FakeContext extends EventTarget {
  state = "suspended";
  currentTime = 1;
  destination = {};
  constructor() {
    super();
    contexts.push(this);
  }
  turn(state: string) {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
  resume = vi.fn(() => {
    if (answer === "refused") return Promise.reject(new Error("NotAllowed"));
    if (answer === "silent") return new Promise(() => {});
    this.turn("running");
    return Promise.resolve();
  });
  suspend = vi.fn(async () => this.turn("suspended"));
  createBiquadFilter = () => node();
  createStereoPanner = () => node();
  createOscillator = () => node();
  createGain = () => {
    const sound = { stopped: false };
    return node({
      connect: vi.fn((next: unknown) => {
        if (next === this.destination) played.push(sound);
        return next;
      }),
      disconnect: vi.fn(() => (sound.stopped = true)),
    });
  };
}

const tap = () => window.dispatchEvent(new MouseEvent("click"));
const talk = (isTalking: boolean) =>
  store.set(
    voiceAtom,
    isTalking ? { type: "listening", words: "", level: 0 } : CLOSED,
  );
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
/** Longer than any sound. */
const OVER = 2_000;

/** A new visit: what is saved stays, and nothing was tapped yet. */
async function open() {
  stop?.();
  vi.resetModules();
  // The voice of the test and of the player are the same.
  vi.doMock("@/voice/conversation/voiceAtom", async (original) => ({
    ...(await original<object>()),
    isTalkingAtom: talkingAtom,
  }));
  player = await import("@/sound/play");
  stop = player.startSounds();
}
const { isTalkingAtom: talkingAtom } =
  await import("@/voice/conversation/voiceAtom");

beforeEach(async () => {
  vi.useFakeTimers();
  played = [];
  contexts = [];
  answer = "running";
  vibrate = vi.fn();
  vi.stubGlobal("AudioContext", FakeContext);
  Object.assign(navigator, { vibrate, maxTouchPoints: 5 });
  talk(false);
  await open();
});
afterEach(() => {
  stop();
  vi.unstubAllGlobals();
  Object.assign(navigator, { vibrate: undefined, maxTouchPoints: 0 });
});

describe("the first tap", () => {
  it("opens the way, and nothing is heard or felt before it", async () => {
    await player.play("added");
    expect(contexts).toHaveLength(0);
    expect(vibrate).not.toHaveBeenCalled();
    tap();
    // In the tap itself: iOS allows it only there.
    expect(contexts).toHaveLength(1);
    void player.play("added");
    await wait(0);
    expect(played).toHaveLength(1);
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it("counts only when the browser says that it was one", async () => {
    vi.stubGlobal("navigator", {
      vibrate,
      maxTouchPoints: 5,
      userActivation: { hasBeenActive: false },
    });
    tap();
    void player.play("added");
    await wait(OVER);
    expect(contexts).toHaveLength(0);
  });
});

it("plays one sound at a time, and then lets the device rest", async () => {
  tap();
  await wait(0);
  void player.play("complete");
  void player.play("complete");
  await wait(100);
  void player.play("complete");
  await wait(100);
  expect(played).toEqual([{ stopped: false }]);
  expect(vibrate).toHaveBeenCalledOnce();
  // Something else has happened: that is news.
  void player.play("wrong");
  await wait(100);
  expect(played).toEqual([{ stopped: true }, { stopped: false }]);
  await wait(OVER);
  expect(played).toEqual([{ stopped: true }, { stopped: true }]);
  expect(contexts).toHaveLength(1);
  expect(contexts[0]!.state).toBe("suspended");

  void player.play("complete");
  await wait(OVER);
  expect(played).toHaveLength(3);
});

describe("while Blip listens or talks", () => {
  it("nothing is heard or felt", async () => {
    tap();
    talk(true);
    await player.play("added");
    expect(played).toEqual([]);
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("a sound that is there already goes away", async () => {
    tap();
    void player.play("complete");
    await wait(100);
    talk(true);
    await wait(60);
    expect(played).toEqual([{ stopped: true }]);
  });
});

describe("off means off", () => {
  const setting = (key: string, on: boolean) =>
    localStorage.setItem(key, JSON.stringify(on));

  it("no sound, but still felt, also after a reload", async () => {
    setting("blip.sound", false);
    for (let visit = 0; visit < 2; visit++) {
      await open();
      tap();
      await player.play("added");
      await wait(OVER);
    }
    expect(contexts).toHaveLength(0);
    expect(vibrate).toHaveBeenCalledTimes(2);
  });

  it("not felt, but still heard", async () => {
    setting("blip.vibration", false);
    await open();
    tap();
    void player.play("added");
    await wait(OVER);
    expect(played).toHaveLength(1);
    expect(vibrate).not.toHaveBeenCalled();
  });
});

describe("a browser that refuses", () => {
  it.each(["refused", "silent"] as const)(
    "%s: no error, nothing late, and the next one can be heard",
    async (how) => {
      answer = how;
      tap();
      void player.play("added");
      await wait(OVER);
      expect(played).toEqual([]);
      answer = "running";
      void player.play("added");
      await wait(OVER);
      expect(played).toHaveLength(1);
    },
  );

  it("has no sound at all: no error", async () => {
    vi.stubGlobal("AudioContext", undefined);
    tap();
    await expect(player.play("added")).resolves.toBeUndefined();
  });

  it("a call comes: the rest of the sound is not heard later", async () => {
    tap();
    void player.play("complete");
    await wait(100);
    contexts[0]!.turn("interrupted");
    await wait(60);
    expect(played).toEqual([{ stopped: true }]);
  });
});
