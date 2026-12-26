import { createPlayer } from "@/voice/audio/player";
import { VoiceError } from "@/voice/types";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const sound = (name: string) => new Blob([name], { type: "audio/mpeg" });

/** jsdom has the element, but it plays nothing. This notes what it is told. */
let element: HTMLAudioElement;
let elements: number;
/** Addresses that were made and not freed yet, with their sound. */
let addresses: Map<string, Blob>;
let refuse: ((reason: Error) => void)[];

beforeEach(() => {
  elements = 0;
  addresses = new Map();
  refuse = [];
  const RealAudio = window.Audio;
  vi.stubGlobal("Audio", function () {
    elements++;
    return (element = new RealAudio());
  });
  const media = HTMLMediaElement.prototype;
  vi.spyOn(media, "load").mockReturnValue();
  vi.spyOn(media, "pause").mockReturnValue();
  // Playing goes on until the test ends it, or refuses it.
  vi.spyOn(media, "play").mockImplementation(
    () => new Promise((_, reject) => refuse.push(reject)),
  );
  let made = 0;
  URL.createObjectURL = vi.fn((blob: Blob) => {
    const address = `blob:test/${++made}`;
    addresses.set(address, blob);
    return address;
  });
  URL.revokeObjectURL = vi.fn((address: string) => {
    addresses.delete(address);
  });
});
afterEach(() => vi.unstubAllGlobals());

const end = () => element.dispatchEvent(new Event("ended"));
const settled = async (promise: Promise<void>) => {
  let done = false;
  void promise.then(() => (done = true));
  await new Promise((resolve) => setTimeout(resolve));
  return done;
};

it("plays a sound and waits for its end", async () => {
  const player = createPlayer();
  const reply = sound("one");
  const played = player.play(reply);
  expect(addresses.get(element.src)).toBe(reply);
  expect(player.playing).toBe(true);
  expect(await settled(played)).toBe(false);

  end();
  await played;
  expect(player.playing).toBe(false);
  expect(addresses.size).toBe(0);
});

it("stops at once: pauses, drops the sound, and play resolves", async () => {
  const player = createPlayer();
  const played = player.play(sound("one"));
  player.stop();
  expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled();
  expect(element.hasAttribute("src")).toBe(false);
  expect(player.playing).toBe(false);
  expect(addresses.size).toBe(0);
  // The browser refuses the play that was cut short. That is no error.
  refuse[0](new DOMException("", "AbortError"));
  await played;
});

it("stops the old sound when a new one comes, on the same element", async () => {
  const player = createPlayer();
  const first = player.play(sound("one"));
  const two = sound("two");
  const second = player.play(two);
  await first;
  refuse[0](new DOMException("", "AbortError"));
  expect(await settled(second)).toBe(false);
  expect([...addresses.values()]).toEqual([two]);
  expect(addresses.has(element.src)).toBe(true);
  expect(player.playing).toBe(true);
  end();
  await second;
  expect(elements).toBe(1);
  expect(addresses.size).toBe(0);
});

it("unlocks with 50 ms of silence, which nobody waits for", async () => {
  const player = createPlayer();
  player.unlock();
  const silence = [...addresses.values()][0];
  expect(silence.type).toBe("audio/wav");
  // 400 samples of one byte at 8,000 Hz, after 44 bytes of header.
  expect(silence.size).toBe(444);
  expect(player.playing).toBe(false);

  const played = player.play(sound("one"));
  expect(player.playing).toBe(true);
  end();
  await played;
  expect(addresses.size).toBe(0);
  expect(elements).toBe(1);
});

it("does not cut off a sound to unlock", () => {
  const player = createPlayer();
  const reply = sound("one");
  void player.play(reply);
  player.unlock();
  expect([...addresses.values()]).toEqual([reply]);
});

it("throws a VoiceError for a sound that cannot be played", async () => {
  const player = createPlayer();
  const broken = player.play(sound("one"));
  element.dispatchEvent(new Event("error"));
  await expect(broken).rejects.toEqual(new VoiceError("provider"));

  const refused = player.play(sound("two"));
  refuse[1](new DOMException("", "NotAllowedError"));
  await expect(refused).rejects.toEqual(new VoiceError("provider"));
  expect(player.playing).toBe(false);
  expect(addresses.size).toBe(0);
});

it("does nothing when there is nothing to stop", () => {
  const player = createPlayer();
  player.stop();
  expect(HTMLMediaElement.prototype.pause).not.toHaveBeenCalled();
});
