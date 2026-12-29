/** What may be offered, what is refused, and that nothing is saved without a tap. */
import { minutesBetween, timeSaid } from "@/ai/side-missions/freeTime";
import { frameAtom, memoryAtom, type Offer } from "@/ai/side-missions/memory";
import {
  accept,
  checkSuggestions,
  decline,
  findOffers,
  lineFor,
  offersFor,
  showOffers,
} from "@/ai/side-missions/offers";
import { tilePlaces, type TilePlace } from "@/ai/side-missions/tilePlaces";
import { place, sampleWorldAt } from "@/ai/testWorld";
import { hiddenKindsAtom } from "@/atoms/hud";
import { mapCentreAtom } from "@/atoms/map";
import { toastWithUndo } from "@/lib/undoToast";
import { mapAtom } from "@/map/mapAtom";
import { db, server } from "@/mocks/server";
import type { EventRead } from "@/types/event/event";
import type { PlaceSearchResult } from "@/types/place/place";
import { queries } from "@/Utils/request/queries";
import { queryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import type { World } from "@/world/types";
import sampleWorld from "@contracts/sample-world.json";
import { getDefaultStore } from "jotai";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/ai/side-missions/tilePlaces", () => ({ tilePlaces: vi.fn() }));
vi.mock("@/lib/undoToast", () => ({ toastWithUndo: vi.fn() }));

const store = getDefaultStore();
const here = sampleWorld.position;
const MONDAY = "2026-12-28T15:00";
const GARDEN = sampleWorld.places.find(({ key }) => key === "garden")!;

/** An invented place of the map, so many metres to the north of me. */
const spot = (
  name: string,
  metres: number,
  category: PlaceSearchResult["category"] = "outdoors",
): TilePlace => ({
  name,
  address: "",
  latitude: here.latitude + metres / 111_195,
  longitude: here.longitude,
  category,
  osm_id: `tile/${name}`,
  kind: "park",
  detail: "",
});
const five = [100, 200, 300, 400, 500].map((m) => spot(`Park ${m}`, m));

const today = (patch: Partial<World> = {}): World => ({
  ...sampleWorldAt(MONDAY, here),
  ...patch,
});

interface Sent {
  free_minutes: number;
  candidates: {
    ref: string;
    name: string;
    distance: string | null;
    open_until: string | null;
  }[];
}
/** What the AI was asked, and what it answers. */
function answerWith(answer: (body: Sent) => object) {
  const sent: Sent[] = [];
  server.use(
    http.post("*/api/v1/ai/suggest/", async ({ request }) => {
      const body = (await request.json()) as Sent;
      sent.push(body);
      return HttpResponse.json(answer(body) as Record<string, unknown>);
    }),
  );
  return sent;
}
const takeAll = ({ candidates }: Sent) => ({
  suggestions: candidates.slice(0, 3).map(({ ref, name }) => ({
    ref,
    title: `Walk to ${name}`,
    reason: "Close by.",
  })),
});
const namesOf = (offers: readonly Offer[]) =>
  offers.map(({ found }) => found.name);

beforeEach(() => {
  startSession({
    access: `mock-access.${Date.now() + 60_000}.a`,
    refresh: "mock-refresh.a",
  });
  vi.mocked(tilePlaces).mockResolvedValue(five);
  vi.mocked(toastWithUndo).mockClear();
  store.set(hiddenKindsAtom, []);
  store.set(mapAtom, null);
  store.set(mapCentreAtom, null);
});

describe("what may be offered", () => {
  const candidates = async (world = today(), said = 60) => {
    const sent = answerWith(() => ({ suggestions: [] }));
    await offersFor(said, { world, ai: true });
    return sent[0]?.candidates ?? [];
  };
  const names = async (...input: Parameters<typeof candidates>) =>
    (await candidates(...input)).map(({ name }) => name);

  it("my own open places come first, and then those of the map", async () => {
    // The garden is the only one of the sample world that is close, open and free.
    expect(await names()).toEqual([
      "Community garden",
      ...five.map(({ name }) => name),
    ]);
  });

  it("only what is close enough for the time", async () => {
    vi.mocked(tilePlaces).mockResolvedValue([
      ...five,
      spot("Far Park", 890),
      spot("Too Far Park", 910),
    ]);
    const found = await names();
    expect(found).toContain("Far Park");
    expect(found).not.toContain("Too Far Park");
    // The garden is 750 m away: too far for half an hour.
    expect(await names(today(), 30)).toEqual([
      "Park 100",
      "Park 200",
      "Park 300",
      "Park 400",
    ]);
  });

  it("nothing where a mission leads to already", async () => {
    // On Tuesday the plants in the garden want water.
    const tuesday = { ...sampleWorldAt("2026-12-29T10:00", here) };
    expect(await names(tuesday)).not.toContain("Community garden");
  });

  it("nothing closed, and nothing that nobody goes to for fun", async () => {
    const at = { latitude: here.latitude, longitude: here.longitude };
    const world = today({
      places: [
        place({
          ...at,
          id: "a",
          name: "Closed gallery",
          category: "culture",
          opening_rules: [{ days: [2], open: "10:00", close: "18:00" }],
        }),
        place({
          ...at,
          id: "b",
          name: "Open gallery",
          category: "culture",
          opening_rules: [{ days: [1], open: "10:00", close: "18:00" }],
        }),
        ...(["home", "work", "health", "service", "transport"] as const).map(
          (category) =>
            place({ ...at, id: category, name: category, category }),
        ),
      ],
    });
    const found = await candidates(world);
    expect(found[0]).toMatchObject({
      name: "Open gallery",
      open_until: "2026-12-28T18:00",
    });
    expect(found.slice(1).map(({ name }) => name)).toEqual(
      five.map(({ name }) => name),
    );
  });

  describe("a place where I was lately", () => {
    const visit = (patch: Partial<EventRead>) =>
      ({
        id: "e1",
        verb: "completed",
        mission: "20000000-0000-4000-8000-000000000006", // Water the garden plot
        occurred_at: "2026-12-20T10:00:00Z",
        reverts: null,
        ...patch,
      }) as EventRead;
    const offered = async (...events: EventRead[]) => {
      queryClient.setQueryData(queries.events().queryKey, events);
      return (await names()).includes("Community garden");
    };

    it("is left out for 14 days", async () => {
      expect(await offered()).toBe(true);
      expect(await offered(visit({}))).toBe(false);
      expect(await offered(visit({ verb: "arrived" }))).toBe(false);
      expect(await offered(visit({ verb: "started" }))).toBe(true);
      expect(
        await offered(visit({ occurred_at: "2026-12-14T09:00:00Z" })),
      ).toBe(true);
    });
    it("comes back when that was undone", async () => {
      const undo = visit({ id: "e2", verb: "undone", reverts: "e1" });
      expect(await offered(undo, visit({}))).toBe(true);
    });
  });

  it("a place that is both mine and on the map is there once", async () => {
    const twin = { ...spot("COMMUNITY GARDEN", 0), ...pick(GARDEN) };
    vi.mocked(tilePlaces).mockResolvedValue([...five, twin, five[0]!]);
    const found = await names();
    expect(found.filter((name) => /garden/i.test(name))).toHaveLength(1);
    expect(found.filter((name) => name === "Park 100")).toHaveLength(1);
  });

  it("at most 20, with a mix of kinds", async () => {
    vi.mocked(tilePlaces).mockResolvedValue([
      ...Array.from({ length: 30 }, (_, i) => spot(`Cafe ${i}`, i + 1, "food")),
      spot("One museum", 600, "culture"),
    ]);
    const found = await names();
    expect(found).toHaveLength(20);
    expect(found.slice(0, 3)).toEqual([
      "Community garden",
      "Cafe 0",
      "One museum",
    ]);
  });
});

const pick = ({ latitude, longitude }: typeof GARDEN) => ({
  latitude,
  longitude,
});

describe("what the AI is told", () => {
  it("names and rough distances, and nothing that says where I am", async () => {
    const sent = answerWith(takeAll);
    await offersFor(60, { world: today(), ai: true });
    expect(sent[0]?.free_minutes).toBe(60);
    expect(sent[0]?.candidates.slice(0, 2)).toEqual([
      {
        ref: "c1",
        name: "Community garden",
        category: "outdoors",
        distance: "about 700 m",
        open_until: null,
      },
      {
        ref: "c2",
        name: "Park 100",
        category: "outdoors",
        distance: "about 100 m",
        open_until: null,
      },
    ]);
    const text = JSON.stringify(sent[0]);
    expect(text).not.toMatch(/latitude|longitude|osm|tile\//);
    expect(text).not.toMatch(/9\.9\d|76\.2\d/);
  });

  it("no distance when nobody knows where I am", async () => {
    store.set(mapAtom, { getZoom: () => 14 } as never);
    store.set(mapCentreAtom, here);
    const sent = answerWith(takeAll);
    const world = today({ position: null });
    const offers = await offersFor(60, { world, ai: true });
    expect(sent[0]?.candidates[0]?.distance).toBeNull();
    expect(lineFor(offers, world)).toBe(
      "3 side missions nearby, such as Community garden.",
    );
  });

  it("nothing at all when the map shows half a continent", async () => {
    store.set(mapAtom, { getZoom: () => 4 } as never);
    store.set(mapCentreAtom, here);
    const sent = answerWith(takeAll);
    const world = today({ position: null });
    expect(await offersFor(60, { world, ai: true })).toEqual([]);
    expect(sent).toEqual([]);
    expect(lineFor([], world)).toBe(
      "I can't see where you are, so I can't look nearby.",
    );
  });
});

describe("an AI that lies", () => {
  const offer = (ref: string, title: string, reason = "Close by.") => ({
    ref,
    title,
    reason,
  });
  const say = async (...suggestions: object[]) => {
    answerWith(() => ({ suggestions }));
    const time = timeSaid(today(), 60)!;
    const search = { world: today(), time, ai: true };
    return namesOf(await findOffers(search, { fallback: false }));
  };

  it.each([
    ["a place that nobody found", offer("c99", "See the Moon Palace")],
    ["another place's name", offer("c2", "Walk to the Moon Palace")],
    ["half a name", offer("c2", "Walk to the Park")],
    ["no title", offer("c2", " ")],
    ["no reason", offer("c2", "Walk to Park 100", "")],
    ["no ref", { title: "Walk to Park 100", reason: "Close by." }],
  ])("%s is not offered", async (_, lie) => {
    expect(await say(lie)).toEqual([]);
  });

  it("the true ones beside a lie stay", async () => {
    expect(
      await say(
        offer("c99", "See the Moon Palace"),
        offer("c2", "Walk to Park 100"),
        offer("c2", "Walk to Park 100 again"),
        offer("c3", "Sit in park 200"),
      ),
    ).toEqual(["Park 100", "Park 200"]);
  });

  it("no more than three", async () => {
    const four = [100, 200, 300, 400].map((m, i) =>
      offer(`c${i + 2}`, `Walk to Park ${m}`),
    );
    expect(await say(...four)).toHaveLength(3);
  });

  it("an offer is at the place of its candidate, whatever the answer says", async () => {
    answerWith(() => ({
      suggestions: [
        { ...offer("c2", "Walk to Park 100"), latitude: 1, longitude: 2 },
      ],
    }));
    const [found] = await offersFor(60, { world: today(), ai: true });
    expect(found?.found).toEqual(five[0]);
  });

  it("an answer without a list counts as a failure", () => {
    const time = timeSaid(today(), 60)!;
    for (const answer of [null, {}, { suggestions: "all" }, []])
      expect(checkSuggestions(answer, new Map(), time)).toBeNull();
  });
});

describe("without the AI", () => {
  it("my three nearest open places, with a plain reason, and nobody is asked", async () => {
    const sent = answerWith(takeAll);
    vi.mocked(tilePlaces).mockClear();
    const world = today({
      places: [400, 100, 300, 200].map((metres) =>
        place({
          ...spot("", metres),
          id: `p${metres}`,
          name: `Garden ${metres}`,
          category: "outdoors",
        }),
      ),
    });
    const offers = await offersFor(0, { world, ai: false });
    expect(offers.map(({ title, reason }) => [title, reason])).toEqual(
      [100, 200, 300].map((metres) => [
        `Visit Garden ${metres}`,
        "It's close, and open now.",
      ]),
    );
    expect(sent).toEqual([]);
    expect(tilePlaces).not.toHaveBeenCalled();
  });

  it("the same when the AI fails and I asked, and silence when I didn't", async () => {
    server.use(
      http.post("*/api/v1/ai/suggest/", () =>
        HttpResponse.json({ errors: [] }, { status: 503 }),
      ),
    );
    const world = today();
    const search = { world, time: timeSaid(world, 60)!, ai: true };
    expect(namesOf(await findOffers(search, { fallback: true }))).toEqual([
      "Community garden",
    ]);
    expect(await findOffers(search, { fallback: false })).toEqual([]);
  });
});

describe("an offer", () => {
  const find = async (...found: TilePlace[]) => {
    vi.mocked(tilePlaces).mockResolvedValue(found);
    answerWith(takeAll);
    const world = today();
    const offers = await offersFor(60, { world, ai: true });
    showOffers(offers, world, { by: "me" });
    return { world, offers };
  };
  const shown = () => namesOf(store.get(memoryAtom).offers);

  it("is only shown: nothing is saved until I say so", async () => {
    const { offers } = await find(five[0]!);
    expect(offers).toHaveLength(2);
    expect(shown()).toEqual(["Community garden", "Park 100"]);
    expect(db.state.events).toEqual([]);
    expect(db.state.places).toHaveLength(sampleWorld.places.length);
    expect(db.state.missions).toHaveLength(sampleWorld.missions.length);
  });

  it("ends with the time, or when the place closes", async () => {
    const at = { latitude: here.latitude, longitude: here.longitude };
    const gallery = place({
      ...at,
      name: "Gallery",
      category: "culture",
      opening_rules: [{ days: [1], open: "10:00", close: "15:30" }],
    });
    vi.mocked(tilePlaces).mockResolvedValue(five);
    answerWith(takeAll);
    const world = today({ places: [gallery] });
    const offers = await offersFor(60, { world, ai: true });
    expect(offers.map(({ until }) => minutesBetween(MONDAY, until))).toEqual([
      30, 60, 60,
    ]);
  });

  it("frames me and all of them, when I asked", async () => {
    await find(five[0]!);
    expect(store.get(frameAtom)).toHaveLength(3);
    store.set(frameAtom, null);
    const world = today();
    showOffers(store.get(memoryAtom).offers, world, { by: "blip" });
    expect(store.get(frameAtom)).toBeNull();
    expect(store.get(memoryAtom).noticed).toEqual([MONDAY]);
  });

  it("at a place of mine becomes one exploration mission", async () => {
    const { offers } = await find();
    store.set(hiddenKindsAtom, ["chore", "exploration"]);
    await accept(offers[0]!);
    expect(db.state.missions.at(-1)).toMatchObject({
      title: "Walk to Community garden",
      kind: "exploration",
      place: GARDEN.id,
      recurrence: { type: "once" },
    });
    expect(db.state.places).toHaveLength(sampleWorld.places.length);
    expect(db.state.events.map(({ event }) => event.source)).toEqual([
      "suggestion",
    ]);
    expect(shown()).toEqual([]);
    // It would be gone from the map otherwise.
    expect(store.get(hiddenKindsAtom)).toEqual(["chore"]);
  });

  it("at a place of the map saves the place too, and one Undo takes both back", async () => {
    const { offers } = await find(five[0]!);
    await accept(offers[1]!);
    const saved = db.state.places.at(-1)!;
    expect(saved).toMatchObject({
      name: "Park 100",
      category: "outdoors",
      source: "osm",
      longitude: here.longitude,
    });
    expect(saved.latitude).toBeCloseTo(five[0]!.latitude, 6);
    expect(db.state.missions.at(-1)).toMatchObject({
      title: "Walk to Park 100",
      place: saved.id,
    });
    const [first, second] = db.state.events.map(({ event }) => event);
    expect(first?.batch_id).toBe(second?.batch_id);
    expect(shown()).toEqual(["Community garden"]);

    const [text, undo] = vi.mocked(toastWithUndo).mock.calls[0]!;
    expect(text).toBe("On the map.");
    expect((await undo?.())?.ok).toBe(true);
    expect(db.state.places).toHaveLength(sampleWorld.places.length);
    expect(db.state.missions).toHaveLength(sampleWorld.missions.length);
    // It is an offer again.
    expect(shown()).toEqual(["Community garden", "Park 100"]);
  });

  it("stays when adding it fails", async () => {
    const { offers } = await find();
    server.use(
      http.post("*/api/v1/mission/", () =>
        HttpResponse.json(
          { errors: [{ type: "server_error", msg: "It broke." }] },
          { status: 500 },
        ),
      ),
    );
    await accept(offers[0]!);
    expect(shown()).toEqual(["Community garden"]);
    expect(vi.mocked(toastWithUndo).mock.calls[0]?.[0]).toBe("It broke.");
  });

  it("that I don't want now is hidden for 30 days, on this device", async () => {
    const { world, offers } = await find(five[0]!);
    offers.forEach((offer) => decline(offer, world));
    expect(shown()).toEqual([]);
    expect(db.state.events).toEqual([]);
    expect(localStorage.getItem("blip.side-missions")).toContain("Park 100");

    const later = async (local_now: string) =>
      namesOf(
        await offersFor(60, {
          world: today({ local_now, missions: [] }),
          ai: true,
        }),
      );
    expect(await later("2027-01-27T14:59")).toEqual([]);
    expect(await later("2027-01-27T15:00")).toEqual([
      "Community garden",
      "Park 100",
    ]);
  });
});
