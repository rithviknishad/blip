import { SETTLE_MS, useTapGuard } from "@/components/MissionCard/tapGuard";
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("useTapGuard", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-28T06:20:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("lets a tap through when the card opens", () => {
    const { result } = renderHook(() => useTapGuard("upcoming"));
    expect(result.current()).toBe(true);
  });

  it("ignores taps for 600 ms after the status changes", () => {
    const { result, rerender } = renderHook(
      ({ status }) => useTapGuard(status),
      {
        initialProps: { status: "available" },
      },
    );
    rerender({ status: "active" });
    expect(SETTLE_MS).toBe(600);
    expect(result.current()).toBe(false);
    vi.advanceTimersByTime(599);
    expect(result.current()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(result.current()).toBe(true);
  });

  it("counts each change again", () => {
    const { result, rerender } = renderHook(
      ({ status }) => useTapGuard(status),
      {
        initialProps: { status: "available" },
      },
    );
    rerender({ status: "active" });
    vi.advanceTimersByTime(SETTLE_MS);
    rerender({ status: "done" });
    expect(result.current()).toBe(false);
  });
});
