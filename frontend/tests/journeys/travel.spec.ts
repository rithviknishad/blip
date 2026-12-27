import { expect, test, type Page } from "@playwright/test";
import type { Map as MapLibreMap } from "maplibre-gl";

import { cellAt, cellBounds } from "../../src/map/areas";
import type { Cell } from "../../src/types/area/area";
import { rideFrom, type Step } from "../fixtures/tracks/far";
import { expectAccessible, quietConsole, signIn } from "../helpers/app";

type SpiedWindow = typeof window & {
  /** Only in the build with the mock server. */
  blipMap: MapLibreMap;
  /** The newest position of each watch of the page. */
  seen: Map<number, string>;
  /** Hands a request to the test, also over a reload. */
  tell: (request: Sent) => Promise<void>;
};
interface Sent {
  method: string;
  url: string;
  headers: string;
  body: string;
}

/** An invented town in the Alps, near the edge between two cells that have a file. */
const TOWN = { name: "Valley Town", latitude: 46.68, longitude: 10.78 };
const HOME = "10/728/483";
/** The tests have files for two areas only. */
const NO_FILE = [/Failed to load resource/];

/**
 * Writes down every request of the page, and is the public map that knows one town. The
 * mock server takes the place of `fetch` when the page starts, so this stands in front of
 * whatever is there.
 */
async function listen(page: Page) {
  const requests: Sent[] = [];
  await page.exposeFunction("tell", (request: Sent) => {
    requests.push(request);
  });
  await page.addInitScript((town) => {
    const inFrontOf =
      (answer: typeof fetch): typeof fetch =>
      async (input, init) => {
        const request = new Request(input, init);
        const { method, url } = request;
        // The token says nothing here, and its number looks like a position.
        request.headers.delete("Authorization");
        const headers = JSON.stringify([...request.headers]);
        const body = await request.clone().text();
        void (window as SpiedWindow).tell({ method, url, headers, body });
        const query = new URL(url).searchParams.get("q");
        if (query !== town.name) return answer(input, init);
        const found = {
          ...town,
          address: "",
          category: "other",
          osm_id: "node/1",
        };
        return Response.json({ results: [found] });
      };
    let now = inFrontOf(window.fetch.bind(window));
    Object.defineProperty(window, "fetch", {
      get: () => now,
      set: (answer: typeof fetch) => (now = inFrontOf(answer)),
    });
  }, TOWN);
  /** The bodies of what was asked of the areas. */
  const asked = () =>
    requests
      .filter(({ method, url }) => method === "POST" && url.includes("/area/"))
      .map(({ body }) => body);
  return { requests, asked };
}

/** Until the map is drawn. A page that is left before that says so in the console. */
const mapIsThere = (page: Page) =>
  page.waitForFunction(() =>
    (window as SpiedWindow).blipMap?.isSourceLoaded("base"),
  );

/** How many streets are drawn. */
const streets = (page: Page) =>
  page.evaluate(() => {
    const map = (window as SpiedWindow).blipMap;
    const layers = ["major-road", "medium-road", "minor-road", "highway-road"];
    return map.areTilesLoaded()
      ? map.queryRenderedFeatures({ layers }).length
      : 0;
  });

const kept = (page: Page) =>
  page.evaluate(async () =>
    (await (await caches.open("blip-map-files-v1")).keys()).map(
      ({ url }) => new URL(url).pathname,
    ),
  );

test("I say where I go on Friday, and its map is there without a connection", async ({
  page,
  context,
}, info) => {
  const quiet = quietConsole(page, [
    ...NO_FILE,
    /FetchEvent\.respondWith received an error: TypeError: Load failed/,
    /Fetch API cannot load/,
  ]);
  const { asked } = await listen(page);
  await signIn(page, info);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const title = `Trip to ${TOWN.name}`;
  await page.evaluate(
    ([name, title]) =>
      sessionStorage.setItem(
        "blip.mock.ai.command",
        JSON.stringify([
          {
            status: 200,
            body: {
              commands: [
                {
                  name: "create_mission",
                  args: { title, kind: "main", starts_on: "2027-01-01" },
                },
                { name: "unlock_area", args: { place_name: name } },
              ],
              reply: "Friday it is. The map is on its way.",
              question: null,
              options: [],
              mission_id: null,
            },
          },
        ]),
      ),
    [TOWN.name, title] as const,
  );

  await test.step("one sentence makes the mission, and asks for the map", async () => {
    await page
      .getByRole("textbox", { name: "Tell me what to do" })
      .fill(`I'm going to ${TOWN.name} on Friday`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("On the map.", { exact: true })).toBeVisible();
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect
      .poll(asked)
      .toEqual([
        `{"cell":"10/542/361","name":"${TOWN.name}"}`,
        `{"cell":"10/543/361","name":"${TOWN.name}"}`,
      ]);
    await expectAccessible(page);
  });

  await test.step("it comes to this device", async () => {
    await expect
      .poll(() => kept(page), { timeout: 15_000 })
      .toEqual(
        expect.arrayContaining([
          "/tiles/areas/10-542-361-20261224.pmtiles",
          "/tiles/areas/10-543-361-20261224.pmtiles",
        ]),
      );
  });

  await test.step("on Friday I am there, in a tunnel", async () => {
    await context.setOffline(true);
    await page.reload();
    await mapIsThere(page);
    await page.evaluate(({ longitude, latitude }) => {
      const map = (window as SpiedWindow).blipMap;
      map.jumpTo({ center: [longitude, latitude], zoom: 12 });
    }, TOWN);
    // Locked ground has none at all.
    await expect.poll(() => streets(page)).toBeGreaterThan(3);
    // There is nothing left to unlock, so nothing is offered.
    await expect(page.getByText(/^Unlock/)).toBeHidden();
    await context.setOffline(false);
  });

  quiet();
});

test("a mission at a place that is far away asks for its ground", async ({
  page,
}, info) => {
  const quiet = quietConsole(page, NO_FILE);
  const { requests, asked } = await listen(page);
  await page.route("**/config.json", (route) =>
    route.fulfill({
      json: {
        api_url: "",
        map_center: { longitude: 10.72, latitude: 46.68 },
        map_zoom: 12,
      },
    }),
  );
  await signIn(page, info);
  await mapIsThere(page);
  await page.goto("/places/new");
  await page.getByLabel("Name", { exact: true }).fill("Valley inn");
  await page.getByRole("button", { name: "Drop a pin" }).click();
  // Not where the settings say: by now the service worker may answer for them, with those
  // of the app, and no route of a test sees that.
  await mapIsThere(page);
  await page.evaluate(() =>
    (window as SpiedWindow).blipMap.jumpTo({
      center: [10.72, 46.68],
      zoom: 12,
    }),
  );
  await page.getByRole("button", { name: "Use this spot" }).click();
  await page.getByRole("button", { name: "Save place" }).click();
  await expect(page.getByText("Valley inn saved")).toBeVisible();
  // A place alone says nothing about when I go there, if ever.
  expect(asked()).toEqual([]);

  await mapIsThere(page);
  // As a link does it. The app is still busy with its own way to the new place, and a
  // page that is loaded from the start would be in the way of that.
  await page.evaluate(() => history.pushState(null, "", "/missions/new"));
  await page.getByLabel("What", { exact: true }).fill("Dinner");
  await page.getByRole("combobox", { name: "Where" }).click();
  await page.getByRole("option", { name: "Valley inn" }).click();
  await page.getByRole("button", { name: "Save mission" }).click();
  await expect(page.getByText("Dinner saved")).toBeVisible();
  // Only its own cell, and nothing about the inn.
  await expect.poll(asked).toEqual(['{"cell":"10/542/361","name":""}']);
  await mapIsThere(page);
  await page.reload();
  await mapIsThere(page);
  await expect
    .poll(() => kept(page), { timeout: 15_000 })
    .toContain("/tiles/areas/10-542-361-20261224.pmtiles");
  expect(asked()).toHaveLength(1);
  const areas = requests.filter(({ url }) => url.includes("/area/"));
  for (const { url, headers } of areas)
    expect(url + headers).not.toMatch(/\d\.\d|inn/);
  quiet();
});

/* A ride ------------------------------------------------------------------ */

/** Seconds between two positions that the page hears about. */
const EVERY = 20;
const EAST = 90;

/** By a fast train to the east, over seven cells. Only the first one is unlocked. */
const { west, east, north, south } = cellBounds(HOME);
const START = {
  latitude: (north + south) / 2,
  longitude: (west + east) / 2,
};
const ride = rideFrom(START, [{ minutes: 74, speed: 60, course: EAST }], {
  every: EVERY,
});

/**
 * Before the page runs: the browser stamps a position with the real time, but the page
 * lives on another clock, so its time is put there.
 */
async function openOnTheTrain(page: Page) {
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ ...START, accuracy: 12 });
  await page.clock.install({ time: new Date("2026-12-28T09:00:00+05:30") });
  await page.addInitScript(() => {
    const seen = new Map<number, string>();
    (window as SpiedWindow).seen = seen;
    const { watchPosition } = Geolocation.prototype;
    let watches = 0;
    Geolocation.prototype.watchPosition = function (found, ...rest) {
      const watch = watches++;
      const restamped = ({ coords }: GeolocationPosition) => {
        seen.set(watch, `${coords.latitude},${coords.longitude}`);
        found({ coords, timestamp: Date.now() } as GeolocationPosition);
      };
      return watchPosition.call(this, restamped, ...rest);
    };
  });
}

async function goOn(page: Page, steps: readonly Step[]) {
  for (const { fix } of steps) {
    const { latitude, longitude, accuracy } = fix;
    await page.clock.fastForward(EVERY * 1000);
    await page.context().setGeolocation({ latitude, longitude, accuracy });
    await page.waitForFunction((here) => {
      const { seen } = window as SpiedWindow;
      return seen.size > 0 && [...seen.values()].every((spot) => spot === here);
    }, `${latitude},${longitude}`);
  }
}

test("a long ride never runs off the map, six areas a day", async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const quiet = quietConsole(page, NO_FILE);
  const { requests, asked } = await listen(page);
  await openOnTheTrain(page);
  await signIn(page, info);
  await mapIsThere(page);
  const cells = [...new Set(ride.map(({ spot }) => cellAt(spot)))];
  expect(cells).toHaveLength(8);
  /** The index of the first position in each cell. */
  const entries = cells.map((cell) =>
    ride.findIndex(({ spot }) => cellAt(spot) === cell),
  );
  const names = (all: Cell[]) =>
    all.map((cell) => `{"cell":"${cell}","name":""}`);

  await test.step("each is asked for once, minutes before I get there", async () => {
    let gone = 0;
    for (const [index, entry] of entries.slice(1, 4).entries()) {
      // Three minutes before the edge.
      const until = entry - (3 * 60) / EVERY;
      await goOn(page, ride.slice(gone, until));
      gone = until;
      expect(asked()).toEqual(names(cells.slice(1, index + 2)));
    }
  });

  await test.step("a reload forgets neither them nor the limit of the day", async () => {
    const at = entries[3]! - (3 * 60) / EVERY;
    await page.reload();
    await mapIsThere(page);
    await goOn(page, ride.slice(at));
    // I am in the eighth cell now. The seventh was the last of the day.
    expect(asked()).toEqual(names(cells.slice(1, 7)));
    await expectAccessible(page);
  });

  await test.step("no request says where I am", async () => {
    const spots = new Set(
      ride.flatMap(({ fix }) => [
        fix.latitude.toFixed(3),
        fix.longitude.toFixed(3),
        fix.longitude.toFixed(2),
      ]),
    );
    expect(requests.length).toBeGreaterThan(20);
    for (const { url, headers, body } of requests)
      for (const spot of spots)
        expect(`${url} ${headers} ${body}`).not.toContain(spot);
    // Nor does anything that is kept. The saved places have positions of their own.
    const stored = await page.evaluate(() =>
      JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
    );
    expect(stored).toContain("blip.auto-areas");
    for (const { fix } of ride)
      for (const number of [fix.latitude, fix.longitude])
        expect(stored).not.toContain(number.toFixed(5));
  });

  quiet();
});

test("switched off, a ride asks for nothing", async ({ page }, info) => {
  test.setTimeout(60_000);
  const quiet = quietConsole(page, NO_FILE);
  const { asked } = await listen(page);
  await openOnTheTrain(page);
  await signIn(page, info);
  const ahead = page.getByRole("switch", {
    name: "Unlock the map as I travel",
  });
  await mapIsThere(page);
  await page.goto("/settings");
  await expect(ahead).toBeChecked();
  await ahead.click();
  await mapIsThere(page);
  await page.reload();
  await expect(ahead).not.toBeChecked();
  await goOn(page, ride.slice(0, 15));
  expect(asked()).toEqual([]);

  await ahead.click();
  await goOn(page, ride.slice(15, 25));
  await expect.poll(() => asked()[0]).toBe('{"cell":"10/729/483","name":""}');
  quiet();
});
