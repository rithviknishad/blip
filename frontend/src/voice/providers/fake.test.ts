import type { VoiceSession } from "@/types/voice/voice";
import { FakeSpeechToText } from "@/voice/providers/fake";
import { beforeEach, expect, it, vi } from "vitest";

const session = {} as VoiceSession;
let heard: string[];
const handlers = {
  onOpen: () => heard.push("on"),
  onPartial: (text: string) => heard.push(text),
  onError: () => heard.push("error"),
};
const pass = (ms: number) => vi.advanceTimersByTime(ms);
const say = (...sentences: string[]) =>
  sessionStorage.setItem("blip.mock.voice", JSON.stringify(sentences));

beforeEach(() => {
  vi.useFakeTimers();
  heard = [];
  say("Plant seeds", "Go");
});

it("says one sentence each time, word by word, 80 ms apart", async () => {
  const speech = new FakeSpeechToText();
  await speech.start(session, handlers);
  expect(heard).toEqual(["on"]);
  pass(79);
  expect(heard).toEqual(["on"]);
  pass(1);
  expect(heard).toEqual(["on", "Plant"]);
  pass(5_000);
  expect(heard).toEqual(["on", "Plant", "Plant seeds"]);
  expect(await speech.finish()).toBe("Plant seeds");
  expect(vi.getTimerCount()).toBe(0);

  await speech.start(session, handlers);
  pass(5_000);
  expect(await speech.finish()).toBe("Go");
});

it("says a sentence that is added while it listens", async () => {
  say();
  const speech = new FakeSpeechToText();
  await speech.start(session, handlers);
  pass(1_000);
  expect(heard).toEqual(["on"]);
  say("Undo");
  pass(1_000);
  expect(heard).toEqual(["on", "Undo"]);
  speech.cancel();
});

it("is loud while it talks, and quiet after", async () => {
  const levels: number[] = [];
  const speech = new FakeSpeechToText();
  await speech.start(session, {
    ...handlers,
    onLevel: (level) => levels.push(level),
  });
  pass(240);
  expect(levels).toEqual([0.6, 0.6, 0]);
  speech.cancel();
});

it("gives the words said so far when it is cut off, and the same again", async () => {
  const speech = new FakeSpeechToText();
  await speech.start(session, handlers);
  pass(80);
  expect(await speech.finish()).toBe("Plant");
  expect(await speech.finish()).toBe("Plant");
  pass(1_000);
  expect(heard).toEqual(["on", "Plant"]);
});

it("has nothing after a cancel", async () => {
  const speech = new FakeSpeechToText();
  await speech.start(session, handlers);
  pass(80);
  speech.cancel();
  expect(await speech.finish()).toBe("");
  pass(1_000);
  expect(heard).toEqual(["on", "Plant"]);
});
