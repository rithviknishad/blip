import { findNearby, lineOf } from "@/ai/nearby/find";
import { aboutOf, kindText, missionKindOf } from "@/ai/nearby/kinds";
import { googleUrl } from "@/ai/nearby/links";
import { tilePlaces, type TilePlace } from "@/ai/side-missions/tilePlaces";
import { idOf, place, world as worldOf } from "@/ai/testWorld";
import type { NearbyAsk } from "@/ai/types";
import { mapCentreAtom } from "@/atoms/map";
import { metresBetween } from "@/lib/geo";
import { mapAtom } from "@/map/mapAtom";
import { isUnlocked } from "@/map/tiles";
import type { World } from "@/world/types";
import sampleWorld from "@contracts/sample-world.json";
import { getDefaultStore } from "jotai";
import type { Map as MapLibreMap } from "maplibre-gl";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/ai/side-missions/tilePlaces", () => ({ tilePlaces: vi.fn() }));
vi.mock("@/map/tiles", async (load) => ({
  ...(await load<object>()),
  isUnlocked: vi.fn(() => true),
}));

const here = sampleWorld.position;
const FOOD: NearbyAsk = {
  what: "food places",
  kinds: ["restaurant", "cafe"],
  words: [],
};
const spot = (
  name: string,
  metres: number,
  detail = "",
  kind = "restaurant",
): TilePlace => ({
  name,
  address: "",
  latitude: here.latitude + metres / 111_195,
  longitude: here.longitude,
  category: "food",
  osm_id: `tile/${name}${metres}`,
  kind,
  detail,
});

/** The map has these, and gives what is wanted and in reach, the closest first. */
function mapHas(...places: TilePlace[]) {
  vi.mocked(tilePlaces).mockImplementation(
    async (point, metres, _signal, wanted) =>
      places
        .flatMap((one) => {
          const category = wanted!.categoryOf(one.kind);
          return category ? [{ ...one, category }] : [];
        })
        .filter((one) => metresBetween(point, one) <= metres),
  );
}
const at = (patch: Partial<World> = {}): World => ({
  ...worldOf({ missions: [], places: [] }),
  position: here,
  local_now: "2026-12-28T13:00",
  ...patch,
});
const names = async (ask: NearbyAsk, world = at()) =>
  (await findNearby(ask, world)).places.map(({ name }) => name);
const reaches = () =>
  vi.mocked(tilePlaces).mock.calls.map(([, metres]) => metres);

beforeEach(() => {
  vi.mocked(tilePlaces).mockReset();
  vi.mocked(isUnlocked).mockReturnValue(true);
  getDefaultStore().set(mapAtom, null);
});

describe("what is found", () => {
  it("the five closest of the kinds that were asked for, and no others", async () => {
    mapHas(
      ...[900, 100, 500, 700, 300].map((m) => spot(`Place ${m}`, m)),
      spot("Bank", 50, "", "bank"),
      spot("Tea house", 200, "", "cafe"),
    );
    expect(await names(FOOD)).toEqual([
      "Place 100",
      "Tea house",
      "Place 300",
      "Place 500",
      "Place 700",
    ]);
    expect(reaches()).toEqual([1_000]);
  });

  it("looks farther only when there is little close by", async () => {
    mapHas(spot("One", 200), spot("Two", 900), spot("Far", 2_500));
    expect(await names(FOOD)).toEqual(["One", "Two", "Far"]);
    expect(reaches()).toEqual([1_000, 3_000]);
  });

  it("a dish is looked for in the name and in the cuisine, in any spelling", async () => {
    mapHas(
      spot("Paris Biriyani Hut", 700),
      spot("Harbour kitchen", 300, "indian;biryani"),
      spot("Plain rice", 100),
      spot("Grand Biryani", 2_000),
    );
    const ask = { ...FOOD, words: ["biryani", "biriyani"] };
    expect(await names(ask)).toEqual([
      "Harbour kitchen",
      "Paris Biriyani Hut",
      "Grand Biryani",
    ]);
    expect((await findNearby(ask, at())).fits).toBe(true);
  });

  it("without any that has the word, the others, and it says so", async () => {
    mapHas(spot("Plain rice", 100));
    const ask = { what: "biryani places", kinds: ["restaurant"], words: ["b"] };
    const search = await findNearby({ ...ask, words: ["biryani"] }, at());
    expect(search.fits).toBe(false);
    expect(lineOf(search, ask.what, at())).toBe(
      "The map names no biryani places near you. The closest of the others is Plain rice, 100 m away.",
    );
  });

  it("one pin for each spot, and it knows what else is there", async () => {
    mapHas(
      ...["KFC", "Pizza", "Coffee", "Kebab", "Juice"].map((name, i) =>
        spot(name, 180 + i),
      ),
      spot("Across the street", 230),
      spot("Harbour kitchen", 400),
      spot("Far corner", 900),
      spot("Far corner two", 1_000), // The same corner, as the map shows it.
    );
    const { places } = await findNearby(FOOD, at());
    expect(places.map(({ name, beside }) => [name, beside])).toEqual([
      ["KFC", ["Pizza", "Coffee", "Kebab"]],
      ["Harbour kitchen", []],
      ["Far corner", ["Far corner two"]],
    ]);
  });

  it("a whole food court is no reason to stop looking", async () => {
    mapHas(
      ...Array.from({ length: 9 }, (_, i) => spot(`Stall ${i}`, 100 + i)),
      spot("Harbour kitchen", 2_000),
    );
    expect(await names(FOOD)).toEqual(["Stall 0", "Harbour kitchen"]);
  });

  it("one that is there twice is found once", async () => {
    mapHas(spot("Harbour kitchen", 300), spot("Harbour kitchen", 320));
    expect(await names(FOOD)).toEqual(["Harbour kitchen"]);
  });

  it("two without a name are two", async () => {
    mapHas(spot("", 100, "", "atm"), spot("", 190, "", "atm"));
    const ask = { what: "ATMs", kinds: ["atm", "bank"], words: [] };
    const search = await findNearby(ask, at());
    expect(search.places).toMatchObject([
      { name: "ATM", unnamed: true, category: "service", about: "ATM" },
      { name: "ATM" },
    ]);
    expect(lineOf(search, "ATMs", at())).toBe(
      "2 ATMs on the map. The closest is 100 m away.",
    );
  });

  it("a name in another script is not shown", async () => {
    mapHas(spot("ഹോട്ടൽ", 100));
    const { places } = await findNearby(FOOD, at());
    expect(places).toMatchObject([{ name: "Restaurant", unnamed: true }]);
  });
});

describe("my own places", () => {
  const mine = (metres: number, patch: object = {}) =>
    place({
      ...spot("My canteen", metres),
      id: idOf(7, 1),
      category: "food",
      ...patch,
    });
  const daily = (open: string, close: string) => ({
    opening_rules: [{ days: [1, 2, 3, 4, 5, 6, 7], open, close }],
  });

  it("come along when I look for food, once, and with their hours", async () => {
    mapHas(spot("My canteen", 210), spot("Other", 100));
    const world = at({ places: [mine(200, daily("08:00", "22:00"))] });
    const { places } = await findNearby(FOOD, world);
    expect(places).toMatchObject([
      { name: "Other", place_id: null, closes: null },
      {
        name: "My canteen",
        place_id: idOf(7, 1),
        about: "One of your places",
        closes: "2026-12-28T22:00",
      },
    ]);
  });

  it("not while they are closed, nor for another kind, nor from far away", async () => {
    mapHas(spot("Pharmacy", 300, "", "pharmacy"), spot("Other", 100));
    const closed = at({ places: [mine(200, daily("18:00", "22:00"))] });
    expect(await names(FOOD, closed)).toEqual(["Other"]);
    const open = at({ places: [mine(200)] });
    const pills = { what: "pharmacies", kinds: ["pharmacy"], words: [] };
    expect(await names(pills, open)).toEqual(["Pharmacy"]);
    expect(await names(FOOD, at({ places: [mine(5_000)] }))).toEqual(["Other"]);
  });
});

describe("where", () => {
  it("around the middle of the map when nobody knows where I am", async () => {
    mapHas(spot("Harbour kitchen", 300));
    const store = getDefaultStore();
    const world = at({ position: null });
    const nowhere = await findNearby(FOOD, world);
    expect(nowhere.problem).toBe("no_position");
    expect(lineOf(nowhere, "food places", world)).toBe(
      "I can't see where you are, so I can't look nearby.",
    );
    store.set(mapAtom, { getZoom: () => 14 } as MapLibreMap);
    store.set(mapCentreAtom, here);
    const search = await findNearby(FOOD, world);
    expect(lineOf(search, "food places", world)).toBe(
      "There are food places here, such as Harbour kitchen.",
    );
  });

  it("nothing there, and ground that is locked, are not the same", async () => {
    mapHas();
    const say = async () =>
      lineOf(await findNearby(FOOD, at()), "food places", at());
    expect(await say()).toBe("I found no food places within 3 km.");
    vi.mocked(isUnlocked).mockReturnValue(false);
    expect(await say()).toBe(
      "I don't know this area yet. Unlock it, and I can look.",
    );
  });
});

it("says how many there are, or names the only one", async () => {
  mapHas(spot("One", 100));
  const say = async () =>
    lineOf(await findNearby(FOOD, at()), "food places", at());
  expect(await say()).toBe("One is the closest, 100 m away.");
  mapHas(spot("One", 100), spot("Two", 1_200));
  expect(await say()).toBe(
    "2 food places on the map. The closest is One, 100 m away.",
  );
});

it.each([
  ["fast_food", "burger;chicken;pizza", "Fast food, Burger, Chicken"],
  ["restaurant", "south_indian", "Restaurant, South indian"],
  ["atm", "", "ATM"],
  ["cafe", "കാപ്പി;coffee_shop", "Cafe, Coffee shop"],
  ["cafe", "cafe", "Cafe"],
])("%s with %j is %j", (kind, detail, text) => {
  expect(aboutOf(kind, detail)).toBe(text);
});

it("a kind that the app never heard of works too", () => {
  expect(kindText("climbing_gym")).toBe("Climbing gym");
  expect(missionKindOf("other")).toBe("chore");
  expect(missionKindOf("food")).toBe("exploration");
});

it("Google Maps is asked for the name at that place, and not anywhere", () => {
  const found = { ...spot("Dal & Roti", 0), latitude: 9.9, longitude: 76.25 };
  expect(googleUrl(found as never)).toBe(
    "https://www.google.com/maps/search/Dal%20%26%20Roti/@9.900000,76.250000,18z",
  );
});
