/** "I have an hour free", from the words to the "?" on the map, typed or spoken. */
import { askDirector, type Outcome } from "@/ai/director";
import { frameAtom, memoryAtom } from "@/ai/side-missions/memory";
import { tilePlaces } from "@/ai/side-missions/tilePlaces";
import { sampleWorldAt } from "@/ai/testWorld";
import { db, server } from "@/mocks/server";
import { startSession } from "@/Utils/request/session";
import type { World } from "@/world/types";
import sampleWorld from "@contracts/sample-world.json";
import { getDefaultStore } from "jotai";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/ai/side-missions/tilePlaces", () => ({ tilePlaces: vi.fn() }));

const store = getDefaultStore();
const here = sampleWorld.position;
const PARCEL = "20000000-0000-4000-8000-000000000004";
const near = (name: string, metres: number) => ({
  name,
  address: "",
  latitude: here.latitude + metres / 111_195,
  longitude: here.longitude,
  category: "outdoors" as const,
  osm_id: `tile/${name}`,
  kind: "park",
  detail: "",
});

const answer = (body: object) =>
  server.use(
    http.post("*/api/v1/ai/command/", () =>
      HttpResponse.json({
        commands: [],
        reply: "",
        question: null,
        options: [],
        mission_id: null,
        ...body,
      } as Record<string, unknown>),
    ),
  );

const ask = (more: Partial<Parameters<typeof askDirector>[0]> = {}) =>
  askDirector({
    text: "I have an hour free",
    earlier: [],
    source: "text",
    world: sampleWorldAt("2026-12-28T15:00", here),
    ...more,
  });
const shown = () => store.get(memoryAtom).offers.map(({ title }) => title);
const replyOf = (outcome: Outcome) =>
  outcome.type === "done" ? outcome.reply : outcome.type;

beforeEach(() => {
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  });
  vi.mocked(tilePlaces).mockResolvedValue(
    [100, 200, 300, 400, 500].map((m) => near(`Park ${m}`, m)),
  );
});

it("puts offers on the map, says so in one sentence, and saves nothing", async () => {
  answer({ reply: "The day is yours.", free_minutes: 60 });
  const outcome = await ask();
  expect(outcome).toEqual({
    type: "done",
    reply: "3 side missions nearby. The closest is Park 100, 100 m away.",
    mission_id: null,
    batch: null,
  });
  expect(shown()).toHaveLength(3);
  expect(db.state.events).toEqual([]);
});

it("a mission that fits stands beside them, instead of a card over them", async () => {
  answer({
    reply: "Post the parcel, it has to go today.",
    mission_id: PARCEL,
    free_minutes: 60,
  });
  const outcome = await ask();
  expect(outcome).toMatchObject({
    reply: "Post the parcel, or one of 3 side missions nearby.",
    mission_id: null,
  });
  // Me and three offers. The post office is far away.
  expect(store.get(frameAtom)).toHaveLength(4);
});

it("without any, the answer stays as it was", async () => {
  vi.mocked(tilePlaces).mockResolvedValue([]);
  const world: World = {
    ...sampleWorldAt("2026-12-28T15:00", here),
    places: [],
  };
  const parcel = { reply: "Post the parcel.", mission_id: PARCEL };
  answer({ ...parcel, free_minutes: 60 });
  expect(await ask({ world })).toMatchObject(parcel);

  answer({ reply: "The day is yours.", free_minutes: 60 });
  expect(replyOf(await ask({ world }))).toBe(
    "I found nothing nearby that fits your time.",
  );
  expect(shown()).toEqual([]);
});

it.each([
  ["no word about time", { reply: "Hello." }],
  ["null", { reply: "Hello.", free_minutes: null }],
  ["a question first", { question: "Which one?", free_minutes: 60 }],
])("%s: no offers", async (_, body) => {
  answer(body);
  await ask();
  expect(shown()).toEqual([]);
  expect(tilePlaces).not.toHaveBeenCalled();
});

it("spoken: the line is said, and offers come only when the words were all", async () => {
  answer({ reply: "", free_minutes: 0 });
  const said: string[] = [];
  const mayRun = (yes: boolean) => async (line: string) => {
    said.push(line);
    expect(shown()).toEqual([]); // Not before I have finished talking.
    return yes;
  };
  expect(await ask({ source: "voice", mayRun: mayRun(false) })).toEqual({
    type: "cancelled",
  });
  expect(shown()).toEqual([]);

  await ask({ source: "voice", mayRun: mayRun(true) });
  expect(shown()).toHaveLength(3);
  expect(said[1]).toBe(
    "3 side missions nearby. The closest is Park 100, 100 m away.",
  );
});

it("stopped while it looks around: nothing is shown", async () => {
  const controller = new AbortController();
  vi.mocked(tilePlaces).mockImplementation(async () => {
    controller.abort();
    return [];
  });
  answer({ reply: "Hello.", free_minutes: 60 });
  expect(await ask({ signal: controller.signal })).toEqual({
    type: "cancelled",
  });
  expect(shown()).toEqual([]);
});
