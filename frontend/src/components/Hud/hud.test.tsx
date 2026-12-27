import {
  barTextAtom,
  briefNextAtom,
  completedTitleAtom,
  hiddenKindsAtom,
} from "@/atoms/hud";
import { pickingAtom } from "@/atoms/map";
import { BANNER_MS, CompleteBanner } from "@/components/Hud/CompleteBanner";
import { Legend } from "@/components/Hud/Legend";
import { ObjectiveTag } from "@/components/Hud/ObjectiveTag";
import type { DerivedStatus, MissionStatus } from "@/engine/types";
import type { World, WorldMission } from "@/world/types";
import sampleWorld from "@contracts/sample-world.json";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createStore, Provider, type createStore as Store } from "jotai";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What `useWorld` returns in each test. The real one needs the query client.
const fake = vi.hoisted(() => ({ world: null as unknown as World }));
vi.mock("@/world/useWorld", () => ({ useWorld: () => fake.world }));

// A link that only shows where it goes. The router needs its own tree.
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    params,
    children,
    ...rest
  }: {
    to: string;
    params?: { missionId: string };
    children: React.ReactNode;
  } & Record<string, unknown>) => (
    <a
      href={params ? to.replace("$missionId", params.missionId) : to}
      {...rest}
    >
      {children}
    </a>
  ),
}));

const LOCAL_NOW = "2026-12-28T06:20";
const sample = sampleWorld.missions[0] as unknown as WorldMission;

function mission(
  id: string,
  title: string,
  kind: WorldMission["kind"],
  status: MissionStatus,
  times: Partial<DerivedStatus> = {},
  extra: Partial<WorldMission> = {},
): WorldMission {
  return {
    ...sample,
    id,
    title,
    kind,
    place: null,
    place_read: null,
    distance_m: null,
    derived: {
      status,
      reason: null,
      occurrence_date: null,
      starts_at: null,
      ends_at: null,
      unlocks_at: null,
      waiting_for: [],
      ...times,
    },
    ...extra,
  };
}

function world(
  missions: WorldMission[],
  position: World["position"] = null,
): World {
  return {
    ready: true,
    failed: false,
    now: "2026-12-28T00:50:00.000Z",
    local_now: LOCAL_NOW,
    timezone: sampleWorld.timezone,
    missions,
    chapters: [],
    focus: null,
    places: [],
    position,
  };
}

function renderHud(store: ReturnType<typeof Store>) {
  return render(
    <Provider store={store}>
      <ObjectiveTag />
      <Legend />
      <CompleteBanner />
    </Provider>,
  );
}

const objectiveTitle = () =>
  document.querySelector(".obj-tag .t")?.textContent ?? null;
const objectiveMeta = () => document.querySelector(".obj-tag .m")?.textContent;

beforeEach(() => {
  vi.useRealTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("the objective", () => {
  it("says what is on now, overdue, upcoming, any time and until when", () => {
    const cases: [WorldMission, RegExp][] = [
      [mission("a", "Catch the ferry", "main", "active"), /Now/],
      [mission("b", "Post the parcel", "chore", "overdue"), /Overdue/],
      [
        mission("c", "Catch the ferry", "main", "upcoming", {
          starts_at: "2026-12-28T06:40",
          ends_at: "2026-12-28T07:10",
        }),
        /6:40 AM/,
      ],
      [mission("d", "Read a book", "exploration", "available"), /Any time$/],
      [
        mission("d", "Read a book", "exploration", "available", {
          ends_at: "2026-12-29T00:00",
        }),
        /Any time today$/,
      ],
      [
        mission("e", "Read a book", "exploration", "available", {
          ends_at: "2026-12-28T12:00",
        }),
        /Until/,
      ],
    ];
    for (const [only, meta] of cases) {
      cleanup();
      fake.world = world([only]);
      renderHud(createStore());
      expect(objectiveTitle()).toBe(only.title);
      expect(objectiveMeta()).toMatch(meta);
      expect(document.querySelector(".obj-tag")?.tagName).toBe("A");
    }
  });

  it("shows the distance and the arrow only with a position and a place", () => {
    const place = {
      ...sampleWorld.places[0],
    } as unknown as NonNullable<WorldMission["place_read"]>;
    const ferry = mission(
      "f",
      "Catch the ferry",
      "main",
      "available",
      {},
      {
        place_read: place,
        distance_m: 700,
      },
    );
    fake.world = world([ferry], {
      latitude: place.latitude,
      longitude: place.longitude,
    });
    renderHud(createStore());
    expect(document.querySelector(".m > span")?.textContent).toBe("700 m");
    expect(document.querySelector(".arrow")).not.toBeNull();

    cleanup();
    fake.world = world([{ ...ferry, distance_m: null }], null);
    renderHud(createStore());
    expect(document.querySelector(".m > span")).toBeNull();
    expect(document.querySelector(".arrow")).toBeNull();
  });

  it("takes the brief's pick while it can still be done", () => {
    const locked = mission("lock", "Catch the ferry", "main", "locked");
    const open = mission("open", "Read a book", "exploration", "available");
    fake.world = world([locked, open]);
    const store = createStore();
    store.set(briefNextAtom, "lock");
    renderHud(store);
    expect(objectiveTitle()).toBe("Read a book");
  });

  it("uses the brief when it points to a mission that can be done", () => {
    const first = mission("first", "Catch the ferry", "main", "available");
    const chosen = mission("chosen", "Post the parcel", "chore", "available");
    fake.world = world([first, chosen]);
    const store = createStore();
    store.set(briefNextAtom, "chosen");
    renderHud(store);
    expect(objectiveTitle()).toBe("Post the parcel");
  });

  it("falls back to the plain rules without a brief", () => {
    const open = mission("open", "Read a book", "exploration", "available");
    fake.world = world([open]);
    renderHud(createStore());
    expect(objectiveTitle()).toBe("Read a book");
  });

  it("says all clear when nothing is next", () => {
    fake.world = world([mission("x", "Old chore", "chore", "done")]);
    renderHud(createStore());
    expect(screen.getByText("All clear")).toBeInTheDocument();
    expect(document.querySelector("a.obj-tag")).toBeNull();
  });

  it("invites a first mission when there are none", () => {
    fake.world = world([]);
    const store = createStore();
    renderHud(store);
    expect(screen.getByText("A fresh map")).toBeInTheDocument();
    expect(
      screen.getByText("Tell me one thing you need to do, and where."),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Post the parcel tomorrow after four",
      }),
    );
    expect(store.get(barTextAtom)).toBe("Post the parcel tomorrow after four");
  });

  it("shows the failure when the missions did not load", () => {
    fake.world = { ...world([]), ready: false, failed: true };
    renderHud(createStore());
    expect(screen.getByText("Your missions didn't load.")).toBeInTheDocument();
  });
});

describe("the legend", () => {
  it("counts the kinds that are still to do", () => {
    fake.world = world([
      mission("1", "A", "main", "available"),
      mission("2", "B", "main", "locked"),
      mission("3", "C", "main", "done"),
      mission("4", "D", "chore", "upcoming"),
    ]);
    renderHud(createStore());
    expect(
      screen.getByRole("button", { name: "Main, 2 left" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Chores, 1 left" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Explore, 0 left" }),
    ).toBeInTheDocument();
  });

  it("hides a kind on a tap, and shows it again", () => {
    fake.world = world([mission("1", "A", "chore", "available")]);
    const store = createStore();
    renderHud(store);
    const chores = screen.getByRole("button", { name: "Chores, 1 left" });
    expect(chores).toHaveAttribute("aria-pressed", "true");
    expect(chores).toHaveAttribute("data-key", "2");

    fireEvent.click(chores);
    expect(store.get(hiddenKindsAtom)).toEqual(["chore"]);
    expect(chores).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(chores);
    expect(store.get(hiddenKindsAtom)).toEqual([]);
  });

  it("is not drawn while the user picks a place", () => {
    fake.world = world([]);
    const store = createStore();
    store.set(pickingAtom, true);
    renderHud(store);
    expect(document.querySelector(".legend")).toBeNull();
  });
});

describe("the mission-complete banner", () => {
  it("shows the title without blocking taps, and goes after 2 s", () => {
    vi.useFakeTimers();
    fake.world = world([]);
    const store = createStore();
    renderHud(store);
    // The region is there before its text, or it would not be read out.
    const region = document.querySelector("[aria-live]");
    expect(region).toBeEmptyDOMElement();
    act(() => store.set(completedTitleAtom, "Catch the ferry"));

    expect(region).toHaveTextContent("Mission completeCatch the ferry");

    // hud.css gives both the clip and the banner `pointer-events: none`.
    const css = readFileSync(
      join(import.meta.dirname, "../../../../docs/design/hud.css"),
      "utf8",
    );
    expect(css).toMatch(/\.banner-clip\{[^}]*pointer-events:none/);
    expect(css).toMatch(/\.banner\{[^}]*pointer-events:none/);

    act(() => vi.advanceTimersByTime(BANNER_MS - 1));
    expect(region).not.toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(1));
    expect(region).toBeEmptyDOMElement();
    expect(store.get(completedTitleAtom)).toBeNull();
  });

  it("starts again for a second mission, for its full time", () => {
    vi.useFakeTimers();
    fake.world = world([]);
    const store = createStore();
    renderHud(store);
    act(() => store.set(completedTitleAtom, "Catch the ferry"));
    const first = document.querySelector(".banner");
    act(() => vi.advanceTimersByTime(BANNER_MS - 100));
    act(() => store.set(completedTitleAtom, "Post the parcel"));

    // A new element, so that its animation runs from the start.
    expect(document.querySelector(".banner")).not.toBe(first);
    act(() => vi.advanceTimersByTime(BANNER_MS - 1));
    expect(screen.getByText("Post the parcel")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByText("Post the parcel")).toBeNull();
  });
});
