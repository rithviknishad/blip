import { createSpeechGate } from "@/voice/audio/speechGate";
import { expect, it } from "vitest";

const push = (gate: ReturnType<typeof createSpeechGate>, levels: number[]) =>
  levels.map((level) => gate.push(level));

it("opens at the third loud chunk in a row, and stays open", () => {
  const gate = createSpeechGate();
  expect(push(gate, [0.13, 0.5, 0.13, 0])).toEqual([false, false, true, true]);
});

it("ignores a short noise, and the threshold itself", () => {
  const gate = createSpeechGate();
  expect(push(gate, [0.9, 0.9, 0.12, 0.9, 0.9, 0])).not.toContain(true);
});

it("starts again after a reset", () => {
  const gate = createSpeechGate();
  push(gate, [0.5, 0.5, 0.5]);
  gate.reset();
  expect(push(gate, [0.5, 0.5, 0.5])).toEqual([false, false, true]);
});

it("takes another threshold and another number of chunks", () => {
  const gate = createSpeechGate({ threshold: 0.5, chunks: 2 });
  expect(push(gate, [0.4, 0.6, 0.6])).toEqual([false, false, true]);
});
