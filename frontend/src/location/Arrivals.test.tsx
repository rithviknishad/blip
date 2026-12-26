import { derived, idOf, mission, place, world } from "@/ai/testWorld";
import { confirmAtom } from "@/atoms/confirm";
import { pickingAtom } from "@/atoms/map";
import { positionAtom } from "@/atoms/position";
import { Toaster } from "@/components/ui/sonner";
import type { MissionStatus } from "@/engine/types";
import { Arrivals } from "@/location/Arrivals";
import Recorder from "@/location/Recorder";
import type { Track } from "@/location/track";
import { db } from "@/mocks/server";
import { queryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import type { World } from "@/world/types";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getDefaultStore } from "jotai";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  world: null as unknown as World,
  path: "/",
  navigate: vi.fn(),
}));
vi.mock("@/world/useWorld", () => ({ useWorld: () => fake.world }));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => fake.navigate,
  useRouterState: () => fake.path,
}));

const store = getDefaultStore();
const JETTY = place();
const PROMPT = "You're at Harbour ferry jetty. Done with it?";
const NOW = Date.parse("2026-12-28T06:20:00+05:30");

const at = (status: MissionStatus, n = 1) =>
  mission(n, {
    place: JETTY.id,
    place_read: JETTY,
    derived: derived(status, {
      occurrence_date: "2026-12-28",
      starts_at: "2026-12-28T06:40",
    }),
  });

let watchers: Map<number, PositionCallback>;
let redraw: () => void;

function open(...missions: ReturnType<typeof at>[]) {
  fake.world = world({ missions });
  const tree = () => (
    <QueryClientProvider client={queryClient}>
      <Arrivals />
      <Toaster />
    </QueryClientProvider>
  );
  const { rerender } = render(tree());
  redraw = () => rerender(tree());
}
const change = (...missions: ReturnType<typeof at>[]) => {
  fake.world = world({ missions });
  redraw();
};

/** The device says where it is, once a second. */
function stay(seconds: number, north = 0) {
  for (let i = 0; i < seconds; i++) {
    vi.setSystemTime(Date.now() + 1000);
    const position = {
      coords: {
        latitude: JETTY.latitude + north / 111_195,
        longitude: JETTY.longitude,
        accuracy: 10,
      },
      timestamp: Date.now(),
    } as GeolocationPosition;
    act(() => watchers.forEach((tell) => tell(position)));
  }
}
/** A notice is there a moment before it can be seen. */
const isAsked = () =>
  waitFor(() => expect(screen.getByText(PROMPT)).toBeVisible());
const events = () => db.state.events.map(({ event }) => event);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  watchers = new Map();
  let next = 1;
  vi.stubGlobal("navigator", {
    userAgent: "test",
    onLine: true,
    geolocation: {
      watchPosition: (tell: PositionCallback) => {
        watchers.set(next, tell);
        return next++;
      },
      clearWatch: (id: number) => watchers.delete(id),
    },
  });
  startSession({
    access: `mock-access.${NOW + 3_600_000}.a`,
    refresh: "mock-refresh.a",
  });
  fake.path = "/";
  store.set(positionAtom, {
    latitude: 0,
    longitude: 0,
    accuracy: 10,
  });
});
afterEach(() => {
  act(() => {
    toast.dismiss();
    store.set(positionAtom, null);
    store.set(pickingAtom, false);
    store.set(confirmAtom, null);
  });
  fake.navigate.mockClear();
  vi.unstubAllGlobals();
});

describe("Arrivals", () => {
  it("records the arrival once, and offers Done", async () => {
    open(at("available"));
    stay(20);
    expect(screen.queryByText(PROMPT)).toBeNull();
    stay(30);
    await isAsked();
    await waitFor(() => expect(events()).toHaveLength(1));
    expect(events()[0]).toMatchObject({
      verb: "arrived",
      mission: idOf(1),
      occurrence_date: "2026-12-28",
      source: "gps",
    });
    expect(fake.navigate).not.toHaveBeenCalled();
    expect(screen.queryByText("Mission 1")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(events()).toHaveLength(2));
    expect(events()[1]).toMatchObject({ verb: "completed", source: "map" });
    change(at("done"));
    await waitFor(() => expect(screen.queryByText(PROMPT)).toBeNull());
    // Undone, the question does not come back.
    change(at("available"));
    stay(30);
    expect(screen.queryByText(PROMPT)).toBeNull();
    expect(events()).toHaveLength(2);
  });

  it("takes the question back when I leave", async () => {
    open(at("available"));
    stay(21);
    await isAsked();
    stay(3, 60);
    expect(screen.getByText(PROMPT)).toBeVisible();
    stay(6, 160);
    await waitFor(() => expect(screen.queryByText(PROMPT)).toBeNull());
  });

  it("does not ask again after it was swiped away", async () => {
    open(at("available"), at("available", 2));
    stay(21);
    await waitFor(() => expect(screen.getAllByText(PROMPT)).toHaveLength(2));
    act(() => void toast.dismiss());
    await waitFor(() => expect(screen.queryByText(PROMPT)).toBeNull());
    // The other one is alone now, which would change the words.
    change(at("available"), at("done", 2));
    stay(30);
    expect(screen.queryByText(PROMPT)).toBeNull();
  });

  it("says which mission it means when two are at one place", async () => {
    open(at("available"), at("overdue", 2));
    stay(21);
    await waitFor(() => expect(screen.getAllByText(PROMPT)).toHaveLength(2));
    expect(screen.getByText("Mission 1")).toBeInTheDocument();
    expect(screen.getByText("Mission 2")).toBeInTheDocument();
    await waitFor(() => expect(events()).toHaveLength(2));
  });

  it("opens the card of an active mission", () => {
    open(at("active"));
    stay(21);
    expect(fake.navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/missions/$missionId",
      params: { missionId: idOf(1) },
    });
  });

  it.each([
    ["another screen is open", () => (fake.path = "/missions")],
    ["a spot is being picked", () => store.set(pickingAtom, true)],
    [
      "a question is open",
      () =>
        store.set(confirmAtom, {
          commands: [],
          source: "map",
          answer: () => {},
        }),
    ],
    [
      "the user is typing",
      () => {
        const input = document.createElement("input");
        document.body.append(input);
        input.focus();
      },
    ],
  ])("opens no card while %s", async (_name, busy) => {
    act(() => void busy());
    open(at("active"));
    stay(21);
    await isAsked();
    expect(fake.navigate).not.toHaveBeenCalled();
    document.querySelectorAll("body > input").forEach((item) => item.remove());
  });

  it("asks for no position before the map has one, nor while hidden", () => {
    store.set(positionAtom, null);
    open(at("available"));
    expect(watchers.size).toBe(0);
    act(() =>
      store.set(positionAtom, { latitude: 0, longitude: 0, accuracy: 10 }),
    );
    expect(watchers.size).toBe(1);

    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(watchers.size).toBe(0);
    hidden.mockReturnValue(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(watchers.size).toBe(1);
  });
});

describe("Recorder", () => {
  it("writes the positions into a file, and sends nothing", async () => {
    let file: Blob | null = null;
    vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      file = blob as Blob;
      return "blob:track";
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.download).toBe("blip-track-2026-12-28T00-50-01.json");
      });

    render(<Recorder />);
    expect(watchers.size).toBe(0);
    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(screen.getByRole("button", { name: "Done" })).toBeDisabled();
    stay(3);
    expect(screen.getByText("3, 10 m")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));

    expect(click).toHaveBeenCalledOnce();
    const track = JSON.parse(await file!.text()) as Track;
    expect(track.starts_at).toBe("2026-12-28T00:50:01.000Z");
    expect(track.fixes).toEqual(
      [0, 1, 2].map((second) => [second, JETTY.latitude, JETTY.longitude, 10]),
    );
    expect(watchers.size).toBe(0);
    expect(events()).toEqual([]);
  });
});
