import { createPlanSender, MINUTE_MS, SETTLE_MS } from "@/alerts/planSender";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const send = vi.fn();
let sender: ReturnType<typeof createPlanSender>;
beforeEach(() => {
  vi.useFakeTimers();
  send.mockClear();
  sender = createPlanSender(send);
});
afterEach(() => sender.stop());

it("sends one plan for several changes at once", () => {
  for (let change = 0; change < 5; change++) sender.want();
  expect(send).not.toHaveBeenCalled();
  vi.advanceTimersByTime(SETTLE_MS);
  expect(send).toHaveBeenCalledOnce();
});

it("sends at most once a minute, and never forgets the last change", () => {
  for (let second = 0; second < 180; second++) {
    sender.want();
    vi.advanceTimersByTime(1000);
  }
  expect(send).toHaveBeenCalledTimes(3);
  vi.advanceTimersByTime(MINUTE_MS);
  expect(send).toHaveBeenCalledTimes(4);
  vi.advanceTimersByTime(10 * MINUTE_MS);
  expect(send).toHaveBeenCalledTimes(4);
});

it("sends what waits when the phone goes into the pocket, and nothing else", () => {
  sender.hurry();
  expect(send).not.toHaveBeenCalled();
  sender.want();
  vi.advanceTimersByTime(SETTLE_MS);
  vi.advanceTimersByTime(10_000);
  sender.want();
  sender.hurry();
  expect(send).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(2 * MINUTE_MS);
  sender.hurry();
  expect(send).toHaveBeenCalledTimes(2);
});

it("stops", () => {
  sender.want();
  sender.stop();
  vi.advanceTimersByTime(MINUTE_MS);
  expect(send).not.toHaveBeenCalled();
});
