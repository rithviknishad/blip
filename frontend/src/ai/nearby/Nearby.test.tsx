/** From the words to the pins, the card and the mission, on the mock server. */
import { Nearby } from "@/ai/nearby/Nearby";
import { foundAtom, openFoundAtom } from "@/ai/nearby/state";
import { tilePlaces, type TilePlace } from "@/ai/side-missions/tilePlaces";
import { sampleWorldAt } from "@/ai/testWorld";
import { CommandBar } from "@/components/Director/CommandBar";
import {
  directorAtom,
  forgetDirector,
} from "@/components/Director/useDirector";
import { toastWithUndo } from "@/lib/undoToast";
import { db, server } from "@/mocks/server";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import type { World } from "@/world/types";
import sampleWorld from "@contracts/sample-world.json";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";

const app = vi.hoisted(() => ({
  world: null as unknown as World,
  path: "/",
  navigate: vi.fn(),
}));
vi.mock("@/world/useWorld", () => ({ useWorld: () => app.world }));
vi.mock("@/ai/side-missions/tilePlaces", () => ({ tilePlaces: vi.fn() }));
vi.mock("@/lib/undoToast", () => ({ toastWithUndo: vi.fn() }));
vi.mock("@/map/tiles", async (load) => ({
  ...(await load<object>()),
  isUnlocked: () => true,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: () => null,
  useNavigate: () => app.navigate,
  useRouterState: ({ select }: { select: (state: object) => unknown }) =>
    select({ location: { pathname: app.path } }),
}));

const store = getDefaultStore();
const here = sampleWorld.position;
const spot = (name: string, metres: number, detail = ""): TilePlace => ({
  name,
  address: "",
  latitude: here.latitude + metres / 111_195,
  longitude: here.longitude,
  category: "food",
  osm_id: `tile/${metres}`,
  kind: "restaurant",
  detail,
});
const reply = (body: object) =>
  server.use(
    http.post("*/api/v1/ai/command/", () =>
      HttpResponse.json({
        ...{ commands: [], reply: "", question: null, options: [] },
        ...{ mission_id: null, free_minutes: null, nearby: null },
        ...body,
      }),
    ),
  );
const FOOD = { what: "food places", kinds: ["restaurant"], words: [] };

const tree = () => (
  <QueryClientProvider client={queryClient}>
    <CommandBar />
    <Nearby />
  </QueryClientProvider>
);
async function ask(words: string) {
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: words } });
  fireEvent.submit(field);
  await vi.waitFor(() =>
    expect(store.get(directorAtom).phase).not.toBe("thinking"),
  );
}
const chip = (name: string) => screen.getByRole("button", { name });
const card = () => screen.queryByRole("region", { name: "Harbour kitchen" });

beforeEach(() => {
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  });
  forgetDirector();
  store.set(foundAtom, []);
  app.world = sampleWorldAt("2026-12-28T13:00", here);
  app.world.places = app.world.places.filter((p) => p.category !== "food");
  app.path = "/";
  vi.mocked(toastWithUndo).mockReset();
  vi.mocked(tilePlaces).mockResolvedValue([
    spot("Harbour kitchen", 300, "indian;seafood"),
    spot("Pier grill", 500),
    spot("Old mill", 900),
  ]);
  queryClient.setQueryData(queries.aiStatus().queryKey, {
    ...{ text: "ready", stt: "off", tts: "off" },
    ...{ spent_this_month: 0, monthly_limit: 10 },
  });
  reply({ nearby: FOOD });
});

it("I ask, and get answers with their distance, the closest first", async () => {
  render(tree());
  await ask("find food nearby");
  expect(store.get(directorAtom)).toMatchObject({
    line: "3 food places on the map. The closest is Harbour kitchen, 300 m away.",
    earlier: [],
  });
  chip("1. Harbour kitchen, 300 m");
  chip("2. Pier grill, 500 m");
  chip("3. Old mill, 900 m");
  // The bar is free for the next words.
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(card()).toBeNull();
});

it("one tap gives its card: what it is, the way there, and what Google knows", async () => {
  render(tree());
  await ask("find food nearby");
  fireEvent.click(chip("1. Harbour kitchen, 300 m"));
  const text = card()!.textContent;
  expect(text).toContain("Restaurant, Indian, Seafood, 300 m away");
  // It never says that a place is open or good.
  expect(text).toContain("The map doesn't know its hours. Google Maps may.");
  const href = (name: string) =>
    screen.getByRole("link", { name }).getAttribute("href");
  expect(href("Directions")).toMatch(/^https:\/\/www\.google\.com\/maps\/dir/);
  expect(href("Google Maps")).toContain("/search/Harbour%20kitchen/@");
  // The answers make room, and the other pins stay to compare.
  expect(
    screen.queryByRole("button", { name: /^2\. Pier grill, / }),
  ).toBeNull();
  fireEvent.click(chip("2. Pier grill"));
  expect(screen.getByRole("region", { name: "Pier grill" })).toBeVisible();
  expect(card()).toBeNull();
});

it("Add makes a mission there, with its place, and the pins go", async () => {
  render(tree());
  await ask("find food nearby");
  fireEvent.click(chip("1. Harbour kitchen, 300 m"));
  await act(async () => fireEvent.click(chip("Add")));
  await vi.waitFor(() => expect(store.get(foundAtom)).toEqual([]));
  const made = db.state.missions.at(-1)!;
  expect(made).toMatchObject({
    title: "Go to Harbour kitchen",
    kind: "exploration",
  });
  expect(db.state.places.find(({ id }) => id === made.place)).toMatchObject({
    name: "Harbour kitchen",
    category: "food",
  });
  expect(toastWithUndo).toHaveBeenCalledWith(
    "On the map.",
    expect.any(Function),
  );
});

it("the search ends with its card, with another screen, and with the next request", async () => {
  const { rerender } = render(tree());
  await ask("find food nearby");
  fireEvent.click(chip("1. Harbour kitchen, 300 m"));
  fireEvent.click(chip("Close"));
  expect(store.get(foundAtom)).toEqual([]);

  await ask("find food nearby");
  fireEvent.click(chip("Close"));
  expect(store.get(foundAtom)).toEqual([]);

  await ask("find food nearby");
  fireEvent.click(chip("1. Harbour kitchen, 300 m"));
  app.path = "/missions";
  rerender(tree());
  expect(store.get(foundAtom)).toEqual([]);
  expect(store.get(openFoundAtom)).toBeNull();
  app.path = "/";

  await ask("find food nearby");
  reply({ reply: "Ferry at 6:40 AM." });
  await ask("when is the ferry");
  expect(store.get(foundAtom)).toEqual([]);
});

it("nothing there: Blip says so, and there is nothing to tap", async () => {
  vi.mocked(tilePlaces).mockResolvedValue([]);
  render(tree());
  await ask("find food nearby");
  expect(store.get(directorAtom)).toMatchObject({
    phase: "idle",
    line: "I found no food places within 3 km.",
  });
  expect(store.get(foundAtom)).toEqual([]);
});

it("what there is to do comes first, and a broken answer changes nothing", async () => {
  render(tree());
  reply({
    nearby: FOOD,
    reply: "Milk, on the map.",
    commands: [
      { name: "create_mission", args: { title: "Buy milk", kind: "chore" } },
    ],
  });
  await ask("buy milk");
  expect(db.state.missions.at(-1)).toMatchObject({ title: "Buy milk" });
  expect(store.get(foundAtom)).toEqual([]);
  reply({ nearby: { what: "food", kinds: [] } });
  await ask("find food nearby");
  expect(store.get(foundAtom)).toEqual([]);
});
