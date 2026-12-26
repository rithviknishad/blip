import { positionAtom } from "@/atoms/position";
import { dispatch } from "@/commands";
import { metresBetween } from "@/lib/geo";
import { db } from "@/mocks/server";
import { queryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import { joinWorld } from "@/world/joinWorld";
import { useWorld } from "@/world/useWorld";
import world from "@contracts/sample-world.json";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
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
      wrapper: ({ children }) => (
        <Provider store={store}>{wrapper({ children })}</Provider>
      ),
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
});
