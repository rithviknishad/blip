import { positionAtom } from "@/atoms/position";
import { dispatch } from "@/commands";
import type { deriveWorld as deriveWorldType } from "@/engine";
import { deriveWorld } from "@/engine";
import { metresBetween } from "@/lib/geo";
import { db, server } from "@/mocks/server";
import { queryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import { nowAtom } from "@/world/clock";
import { joinWorld } from "@/world/joinWorld";
import { useWorld } from "@/world/useWorld";
import world from "@contracts/sample-world.json";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createStore, Provider, useAtomValue } from "jotai";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/engine", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    deriveWorld: vi.fn(actual.deriveWorld as typeof deriveWorldType),
  };
});

const MISSIONS_URL = "http://api.test/api/v1/mission/";

/** A wrapper with the shared query client and one jotai store for the whole test. */
const wrapperWith =
  (store = createStore()) =>
  ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <Provider store={store}>{children}</Provider>
    </QueryClientProvider>
  );

const missionByTitle = (title: string) => {
  const found = db.state.missions.find((m) => m.title === title);
  if (!found) throw new Error(`no mission ${title}`);
  return found;
};

describe("joinWorld", () => {
  it("joins each mission with its place and the distance from the user", () => {
    const position = {
      latitude: world.position.latitude,
      longitude: world.position.longitude,
    };
    const joined = joinWorld({
      missions: db.state.missions,
      chapters: db.state.chapters,
      places: db.state.places,
      events: [],
      now: new Date("2026-12-28T00:50:00Z"),
      timezone: world.timezone,
      position,
    });
    const ferry = joined.missions.find((m) => m.title === "Catch the ferry");
    const jetty = db.state.places.find((p) => p.name === "Harbour ferry jetty");
    expect(ferry?.place_read).toEqual(jetty);
    expect(ferry?.distance_m).toBeCloseTo(metresBetween(position, jetty!), 6);
    expect(ferry?.derived.status).toBe("upcoming");

    const placeless = joined.missions.find((m) => m.place === null);
    expect(placeless?.place_read).toBeNull();
    expect(placeless?.distance_m).toBeNull();

    expect(joined.local_now).toBe("2026-12-28T06:20");
    expect(joined.now).toBe("2026-12-28T00:50:00.000Z");
  });

  it("has no distance without a position", () => {
    const joined = joinWorld({
      missions: db.state.missions,
      chapters: db.state.chapters,
      places: db.state.places,
      events: [],
      now: new Date("2026-12-28T00:50:00Z"),
      timezone: world.timezone,
      position: null,
    });
    expect(joined.missions.every((m) => m.distance_m === null)).toBe(true);
  });
});

describe("useWorld", () => {
  beforeEach(() => {
    // Only the date is fake, so requests still finish.
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-12-28T00:50:00Z"),
    });
    startSession({
      access: `mock-access.${Date.now() + 3_600_000}.a`,
      refresh: "mock-refresh.a",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("is not ready at first, then ready, and changes after a command", async () => {
    const store = createStore();
    store.set(positionAtom, null);
    const { result } = renderHook(() => useWorld(), {
      wrapper: wrapperWith(store),
    });

    expect(result.current.ready).toBe(false);
    expect(result.current.failed).toBe(false);
    expect(result.current.missions).toEqual([]);

    await waitFor(() => expect(result.current.ready).toBe(true));
    const stall = () =>
      result.current.missions.find((m) => m.title === "Open the market stall");
    const ferry = missionByTitle("Catch the ferry");
    expect(
      result.current.missions.find((m) => m.id === ferry.id)?.derived.status,
    ).toBe("upcoming");
    expect(stall()?.derived.waiting_for).toEqual([ferry.id]);

    await act(async () => {
      const outcome = await dispatch("complete", {
        mission_id: ferry.id,
        occurrence_date: "2026-12-28",
      });
      expect(outcome.ok).toBe(true);
    });

    await waitFor(() =>
      expect(
        result.current.missions.find((m) => m.id === ferry.id)?.derived.status,
      ).toBe("done"),
    );
    expect(stall()?.derived.waiting_for).toEqual([]);
  });

  it("gives two callers the same World, and derives nothing again when the position moves", async () => {
    const store = createStore();
    store.set(positionAtom, null);
    const first = renderHook(() => useWorld(), { wrapper: wrapperWith(store) });
    await waitFor(() => expect(first.result.current.ready).toBe(true));

    const derivedBefore = vi.mocked(deriveWorld).mock.calls.length;
    const second = renderHook(() => useWorld(), {
      wrapper: wrapperWith(store),
    });
    expect(second.result.current).toBe(first.result.current);
    expect(vi.mocked(deriveWorld).mock.calls.length).toBe(derivedBefore);

    act(() =>
      store.set(positionAtom, {
        latitude: world.position.latitude,
        longitude: world.position.longitude,
        accuracy: 10,
      }),
    );
    expect(
      first.result.current.missions.some((m) => m.distance_m !== null),
    ).toBe(true);
    expect(second.result.current).toBe(first.result.current);
    expect(vi.mocked(deriveWorld).mock.calls.length).toBe(derivedBefore);
  });

  it("keeps failed true while a query without data tries again, until data arrives", async () => {
    server.use(
      http.get(MISSIONS_URL, () => HttpResponse.json({}, { status: 500 }), {
        once: true,
      }),
    );
    const { result } = renderHook(() => useWorld(), { wrapper: wrapperWith() });
    await waitFor(() => expect(result.current.failed).toBe(true));

    // The next try waits until released, then fails again.
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.get(
        MISSIONS_URL,
        async () => {
          await gate;
          return HttpResponse.json({}, { status: 500 });
        },
        { once: true },
      ),
    );
    void queryClient.refetchQueries({ queryKey: ["missions"] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.current.failed).toBe(true);
    expect(result.current.ready).toBe(false);

    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(result.current.failed).toBe(true);

    // This try is answered from the sample data.
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ["missions"] });
    });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.failed).toBe(false);
    expect(result.current.missions.length).toBeGreaterThan(0);
  });
});

describe("the shared clock", () => {
  it("moves after 30 s, and when the page becomes visible", () => {
    vi.useFakeTimers({
      toFake: ["Date", "setInterval", "clearInterval"],
      now: new Date("2026-12-28T00:50:00Z"),
    });
    try {
      const store = createStore();
      const { result, unmount } = renderHook(() => useAtomValue(nowAtom), {
        wrapper: wrapperWith(store),
      });
      const start = result.current.getTime();

      act(() => {
        vi.advanceTimersByTime(29_000);
      });
      expect(result.current.getTime()).toBe(start);

      act(() => {
        vi.advanceTimersByTime(1_000);
      });
      expect(result.current.getTime()).toBe(start + 30_000);

      act(() => {
        vi.setSystemTime(new Date("2026-12-28T01:00:00Z"));
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(result.current.getTime()).toBe(Date.parse("2026-12-28T01:00:00Z"));
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});
