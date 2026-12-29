/**
 * Where I am stays on the device. This walks through asking, noticing and adding,
 * and looks at every request, whatever route it goes to.
 */
import { askDirector } from "@/ai/director";
import { freeTime } from "@/ai/side-missions/freeTime";
import { memoryAtom } from "@/ai/side-missions/memory";
import {
  accept,
  decline,
  findOffers,
  offersFor,
  showOffers,
} from "@/ai/side-missions/offers";
import { tilePlaces } from "@/ai/side-missions/tilePlaces";
import { sampleWorldAt } from "@/ai/testWorld";
import { server } from "@/mocks/server";
import { startSession } from "@/Utils/request/session";
import sampleWorld from "@contracts/sample-world.json";
import { getDefaultStore } from "jotai";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("@/ai/side-missions/tilePlaces", () => ({ tilePlaces: vi.fn() }));

const here = sampleWorld.position;
const park = (metres: number) => ({
  name: `Park ${metres}`,
  address: "",
  latitude: here.latitude + metres / 111_195,
  longitude: here.longitude,
  category: "outdoors" as const,
  osm_id: `tile/${metres}`,
  kind: "park",
  detail: "",
});

interface Seen {
  route: string;
  text: string;
}
let seen: Promise<Seen>[] = [];
const look = ({ request }: { request: Request }) => {
  const { pathname, search } = new URL(request.url);
  const copy = request.clone();
  const headers = JSON.stringify([...request.headers]);
  seen.push(
    copy.text().then((body) => ({
      route: `${request.method} ${pathname}`,
      text: decodeURIComponent(pathname + search) + headers + body,
    })),
  );
};

/** Moments have decimals too, and say nothing about a place. */
const MOMENT = /\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)/g;
/** Every number that could be my position or that of a place around me, also rounded. */
const spotsIn = (text: string) =>
  (text.replace(MOMENT, "").match(/-?\d+\.\d+/g) ?? [])
    .map(Number)
    .filter(
      (n) =>
        Math.abs(n - here.latitude) < 0.1 || Math.abs(n - here.longitude) < 0.1,
    );

beforeEach(() => {
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  });
  vi.mocked(tilePlaces).mockResolvedValue([100, 200].map(park));
  server.use(
    http.post("*/api/v1/ai/command/", () =>
      HttpResponse.json({
        commands: [],
        reply: "The day is yours.",
        question: null,
        options: [],
        mission_id: null,
        free_minutes: 60,
      }),
    ),
  );
  seen = [];
  server.events.on("request:start", look);
});
afterEach(() => server.events.removeAllListeners());

it("knows a position when it sees one", () => {
  for (const text of ["9.9771", "near=9.98,76.28", "[76.3]", '"9.977100"'])
    expect(spotsIn(text), text).not.toEqual([]);
  expect(spotsIn("2026-12-28T09:30:09.977Z about 700 m, 0.5")).toEqual([]);
});

it("no request says where I am, but the new place that I add", async () => {
  const world = sampleWorldAt("2026-12-28T15:00", here);
  const memory = () => getDefaultStore().get(memoryAtom);

  // I ask.
  const input = { text: "I have an hour free", earlier: [], world };
  await askDirector({ ...input, source: "text" });
  await askDirector({ ...input, source: "voice", mayRun: async () => true });
  expect(memory().offers).toHaveLength(3);

  // Blip notices something by itself, and the AI is off.
  const time = freeTime(world)!;
  const search = { world, time, ai: true };
  const offers = await findOffers(search, { fallback: false });
  showOffers(offers, world, { by: "blip" });
  await offersFor(0, { world, ai: false });

  // I look for a kind of place.
  const nearby = { what: "parks", kinds: ["park"], words: [] };
  server.use(
    http.post("*/api/v1/ai/command/", () =>
      HttpResponse.json({
        ...{ commands: [], reply: "", question: null, options: [] },
        ...{ mission_id: null, nearby },
      }),
    ),
  );
  const found = await askDirector({ ...input, source: "text" });
  expect(found).toMatchObject({ type: "places", answers: [{}, {}] });

  // One that I don't want, one of mine, and one that is new.
  const [garden, first, second] = memory().offers;
  decline(first!, world);
  await accept(garden!);
  await accept(second!);

  const requests = await Promise.all(seen);
  const routes = requests.map(({ route }) => route);
  expect(routes).toContain("POST /api/v1/ai/command/");
  expect(routes).toContain("POST /api/v1/ai/suggest/");
  expect(routes).toContain("POST /api/v1/mission/");
  expect(
    requests.filter(({ text }) => spotsIn(text).length > 0).map((r) => r.route),
  ).toEqual(["POST /api/v1/place/"]);
  expect(
    requests.filter(({ text }) => /latitude|longitude|near=/.test(text)),
  ).toHaveLength(1);
});
