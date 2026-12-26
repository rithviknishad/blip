import type { VoiceSession } from "@/types/voice/voice";
import { FakeSpeechToText } from "@/voice/providers/fake";
import { beforeEach, expect, it, vi } from "vitest";

const session = {} as VoiceSession;
let heard: string[];
const handlers = {
  onPartial: (text: string) => heard.push(`... ${text}`),
  onFinal: (text: string) => heard.push(text),
  onError: () => heard.push("error"),
};
const pass = (ms: number) => vi.advanceTimersByTime(ms);

beforeEach(() => {
  vi.useFakeTimers();
  heard = [];
  sessionStorage.setItem(
    "blip.mock.voice",
    JSON.stringify(["Plant seeds", "Go"]),
  );
});

it("says each sentence word by word, 80 ms apart, and then finishes it", async () => {
  await new FakeSpeechToText().start(session, handlers);
  pass(79);
  expect(heard).toEqual([]);
  pass(1);
  expect(heard).toEqual(["... Plant"]);
  pass(80);
  expect(heard).toEqual(["... Plant", "... Plant seeds"]);
  pass(1_000);
  expect(heard.slice(2)).toEqual(["Plant seeds", "... Plant seeds Go", "Go"]);
  expect(vi.getTimerCount()).toBe(0);
});

it("finishes what was said when it stops", async () => {
  const speech = new FakeSpeechToText();
  await speech.start(session, handlers);
  pass(80);
  await speech.stop();
  await speech.stop();
  pass(1_000);
  expect(heard).toEqual(["... Plant", "Plant"]);
});

it("says nothing more after a cancel", async () => {
  const speech = new FakeSpeechToText();
  await speech.start(session, handlers);
  pass(80);
  speech.cancel();
  await speech.stop();
  pass(1_000);
  expect(heard).toEqual(["... Plant"]);
});

it("is silent when there is nothing to say", async () => {
  sessionStorage.clear();
  await new FakeSpeechToText().start(session, handlers);
  pass(1_000);
  expect(heard).toEqual([]);
});
