/** The layer: when Blip speaks up by itself, the card, and what the taps do. */
import { AskNearby } from "@/ai/side-missions/AskNearby";
import {
  memoryAtom,
  noticingAtom,
  remember,
  type Offer,
} from "@/ai/side-missions/memory";
import { SideMissions } from "@/ai/side-missions/SideMissions";
import { tilePlaces } from "@/ai/side-missions/tilePlaces";
import { sampleWorldAt } from "@/ai/testWorld";
import { cardSlotAtom, hiddenKindsAtom } from "@/atoms/hud";
import { aiOnAtom } from "@/atoms/settings";
import {
  directorAtom,
  forgetDirector,
} from "@/components/Director/useDirector";
import { db, server } from "@/mocks/server";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import type { World } from "@/world/types";
import sampleWorld from "@contracts/sample-world.json";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { fake } = vi.hoisted(() => ({
  fake: { world: null as World | null, path: "/", navigate: vi.fn() },
}));
vi.mock("@/world/useWorld", () => ({ useWorld: () => fake.world }));
vi.mock("@/ai/side-missions/tilePlaces", () => ({ tilePlaces: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => fake.navigate,
  useRouterState: ({ select }: { select: (state: object) => unknown }) =>
    select({ location: { pathname: fake.path } }),
}));

const store = getDefaultStore();
const here = sampleWorld.position;
const AFTERNOON = "2026-12-28T15:00";
const park = {
  name: "Tamarind Park",
  address: "",
  latitude: here.latitude + 0.002,
  longitude: here.longitude,
  category: "outdoors" as const,
  osm_id: "tile/1",
  kind: "park",
  detail: "",
};
const offer: Offer = {
  title: "Walk through Tamarind Park",
  reason: "Some green, close by.",
  place_id: null,
  found: park,
  until: "2026-12-28T16:00",
};

let asked = 0;
const layer = () => (
  <QueryClientProvider client={queryClient}>
    <SideMissions />
  </QueryClientProvider>
);
/** Lets this much time go by, and whatever was asked come back. */
async function pass(ms: number) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  await act(() => vi.advanceTimersByTimeAsync(50));
}
const shown = () => store.get(memoryAtom).offers;

beforeEach(() => {
  asked = 0;
  startSession({
    access: `mock-access.${Date.now() + 600_000}.a`,
    refresh: "mock-refresh.a",
  });
  forgetDirector();
  fake.world = { ...sampleWorldAt(AFTERNOON, here), missions: [] };
  fake.path = "/";
  fake.navigate.mockReset();
  store.set(aiOnAtom, true);
  store.set(noticingAtom, true);
  store.set(hiddenKindsAtom, []);
  queryClient.setQueryData(queries.aiStatus().queryKey, {
    text: "ready",
    stt: "ready",
    tts: "ready",
    spent_this_month: 0,
    monthly_limit: 10,
  });
  vi.mocked(tilePlaces).mockResolvedValue([park]);
  server.use(
    http.post("*/api/v1/ai/suggest/", async ({ request }) => {
      asked += 1;
      const { candidates } = (await request.json()) as {
        candidates: { ref: string; name: string }[];
      };
      const suggestions = candidates.map(({ ref, name }) => ({
        ref,
        title: `Walk to ${name}`,
        reason: "Close by.",
      }));
      return HttpResponse.json({ suggestions });
    }),
  );
});

describe("by itself", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  });

  it("offers after a quiet moment, once, and saves nothing", async () => {
    render(layer());
    await pass(7_000);
    expect(asked).toBe(0);
    await pass(1_500);
    expect(shown().map(({ title }) => title)).toEqual([
      "Walk to Community garden",
      "Walk to Tamarind Park",
    ]);
    expect(store.get(directorAtom).line).toBe(
      "2 side missions nearby. The closest is Tamarind Park, 220 m away.",
    );
    expect(store.get(memoryAtom).noticed).toEqual([AFTERNOON]);
    expect(db.state.events).toEqual([]);

    // Three hours of silence, also when they are gone.
    act(() => remember(() => ({ offers: [] })));
    await pass(60_000);
    expect(asked).toBe(1);
  });

  it.each([
    ["the switch is off", () => store.set(noticingAtom, false)],
    ["the AI is off", () => store.set(aiOnAtom, false)],
    ["explore is hidden", () => store.set(hiddenKindsAtom, ["exploration"])],
    ["a list is open", () => (fake.path = "/missions")],
    ["it is night", () => (fake.world!.local_now = "2026-12-28T23:00")],
    ["nobody knows where I am", () => (fake.world!.position = null)],
    [
      "Blip asked something",
      () =>
        store.set(directorAtom, (state) => ({
          ...state,
          phase: "question" as const,
        })),
    ],
    [
      "it offered something an hour ago",
      () => remember(() => ({ offered_at: "2026-12-28T14:00" })),
    ],
    [
      "it has done so three times today",
      () =>
        remember(() => ({
          noticed: ["2026-12-28T08:00", "2026-12-28T09:00", "2026-12-28T10:00"],
        })),
    ],
    ["there are offers", () => remember(() => ({ offers: [offer] }))],
  ])("keeps quiet while %s", async (_, set) => {
    set();
    render(layer());
    await pass(60_000);
    expect(asked).toBe(0);
  });

  it("what I do in the meantime comes first", async () => {
    const { rerender } = render(layer());
    await pass(5_000);
    fake.path = "/missions/new";
    rerender(layer());
    await pass(20_000);
    expect(asked).toBe(0);
    fake.path = "/";
    rerender(layer());
    await pass(8_500);
    expect(asked).toBe(1);
  });

  it("looks again only after half an hour when there was nothing", async () => {
    server.use(
      http.post("*/api/v1/ai/suggest/", () => {
        asked += 1;
        return HttpResponse.json({ suggestions: [] });
      }),
    );
    render(layer());
    await pass(8_500);
    expect(asked).toBe(1);
    // Nobody asked, so nobody is told that there was nothing.
    expect(store.get(directorAtom).line).toBeNull();
    await pass(29 * 60_000);
    expect(asked).toBe(1);
    await pass(2 * 60_000);
    expect(asked).toBe(2);
  });
});

describe("the card", () => {
  const open = async () => {
    const slot = document.createElement("div");
    document.body.append(document.createElement("div"));
    document.body.lastElementChild!.append(slot);
    store.set(cardSlotAtom, slot);
    remember(() => ({ offers: [offer], offered_at: AFTERNOON }));
    render(layer());
    fireEvent.click(screen.getByRole("button", { name: offer.title }));
    return screen.findByRole("region", { name: offer.title });
  };

  it("says what, why and how far, with two buttons", async () => {
    const card = await open();
    expect(card).toHaveTextContent(
      "Walk through Tamarind Park220 m awaySome green, close by.AddNot now",
    );
    expect(screen.getByRole("heading", { name: offer.title })).toHaveFocus();
  });

  it("Escape and X close it, and the offer stays", async () => {
    await open();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("region")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: offer.title }));
    fireEvent.click(await screen.findByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region")).toBeNull();
    expect(shown()).toEqual([offer]);
    expect(db.state.events).toEqual([]);
  });

  it("Not now takes it off the map and saves nothing", async () => {
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("region")).toBeNull();
    expect(shown()).toEqual([]);
    expect(db.state.events).toEqual([]);
  });

  it("Add makes one mission, also when I tap twice", async () => {
    await open();
    const add = screen.getByRole("button", { name: "Add" });
    fireEvent.click(add);
    fireEvent.click(add);
    await waitFor(() => expect(screen.queryByRole("region")).toBeNull());
    expect(db.state.missions.at(-1)?.title).toBe(offer.title);
    expect(db.state.events.map(({ event }) => event.source)).toEqual([
      "suggestion",
      "suggestion",
    ]);
  });
});

it("an offer goes by itself when its time is over", () => {
  remember(() => ({ offers: [offer], offered_at: AFTERNOON }));
  const { rerender } = render(layer());
  expect(screen.getByRole("button", { name: offer.title })).toBeInTheDocument();
  fake.world = { ...fake.world!, local_now: "2026-12-28T16:00" };
  rerender(layer());
  expect(screen.queryByRole("button", { name: offer.title })).toBeNull();
});

it("with the AI off, a tap asks for my own places", async () => {
  store.set(aiOnAtom, false);
  render(<AskNearby />);
  fireEvent.click(screen.getByRole("button", { name: "Side missions nearby" }));
  await waitFor(() =>
    expect(shown().map(({ title, reason }) => [title, reason])).toEqual([
      ["Visit Community garden", "It's close, and open now."],
    ]),
  );
  expect(store.get(directorAtom).line).toBe(
    "A side mission nearby: Community garden, 750 m away.",
  );
  expect(asked).toBe(0);
});
