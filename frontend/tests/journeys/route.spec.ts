import { expect, test, type Page } from "@playwright/test";
import type { MultiLineString } from "geojson";
import type { GeoJSONSource, Map as MapLibreMap } from "maplibre-gl";

import sampleWorld from "../../../docs/contracts/sample-world.json" with { type: "json" };
import day from "../../../docs/design/map-day.json" with { type: "json" };
import night from "../../../docs/design/map-night.json" with { type: "json" };
import sunset from "../../../docs/design/map-sunset.json" with { type: "json" };
import {
  markers,
  quietConsole,
  setSampleTime,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

declare global {
  interface Window {
    /** Only in the build with the mock server. */
    blipMap: MapLibreMap;
  }
}

type Spot = [longitude: number, latitude: number];

const FERRY = "Catch the ferry";
const START: Spot = [
  sampleWorld.position.longitude,
  sampleWorld.position.latitude,
];
const jetty = sampleWorld.places.find(({ key }) => key === "jetty")!;
const GOAL: Spot = [jetty.longitude, jetty.latitude];

/** Flat metres, which is exact enough for one part of a town. */
const between = ([x1, y1]: Spot, [x2, y2]: Spot) =>
  Math.hypot((x1 - x2) * Math.cos((y1 * Math.PI) / 180), y1 - y2) * 111_195;
const lengthOf = (line: Spot[]) =>
  line.slice(1).reduce((sum, spot, i) => sum + between(line[i]!, spot), 0);
/** A spot every few metres along a line. */
const spotsOn = (line: Spot[]) =>
  line.slice(1).flatMap((to, i) => {
    const from = line[i]!;
    const steps = Math.ceil(between(from, to) / 10);
    return Array.from({ length: steps }, (_, step): Spot => [
      from[0] + ((to[0] - from[0]) * step) / steps,
      from[1] + ((to[1] - from[1]) * step) / steps,
    ]);
  });
const awayFrom = (line: Spot[], spot: Spot) =>
  Math.min(...spotsOn(line).map((one) => between(one, spot)));

/** The line as the map has it now: along the streets, and the dots at its ends. */
async function lineOf(page: Page) {
  const [way, dots] = await page.evaluate(() => {
    // Right after the page is opened there is no map yet.
    const map = window.blipMap as MapLibreMap | undefined;
    return ["blip-waypoint", "blip-waypoint-dots"].map((id) => {
      const source = map?.getSource<GeoJSONSource>(id);
      const { data } = source?.serialize() ?? {};
      return (data as MultiLineString | undefined)?.coordinates ?? [];
    });
  });
  return { way: (way![0] ?? []) as Spot[], dots: dots as Spot[][] };
}
/** More than the two points of a straight line. */
const pointsOfWay = async (page: Page) => (await lineOf(page)).way.length;

/** "1.6 km" in metres. */
const metresIn = (text: string | null) => {
  const [, number, unit] = /([\d.]+) (k?m)/.exec(text ?? "") ?? [];
  return Number(number) * (unit === "km" ? 1000 : 1);
};
const label = (page: Page) => page.locator(".wp");

const moveTo = (page: Page, [longitude, latitude]: Spot) =>
  page.context().setGeolocation({ longitude, latitude, accuracy: 12 });

/** How many spots of the line have no street under them, as the map is drawn. */
async function offTheStreets(page: Page, way: Spot[]) {
  return page.evaluate(
    async ({ spots, middle }) => {
      const map = window.blipMap;
      await new Promise<void>((resolve) => {
        map.once("idle", () => resolve());
        map.jumpTo({ center: middle, zoom: 15, pitch: 0, bearing: 0 });
        map.triggerRepaint();
      });
      const layers = map
        .getStyle()
        .layers.filter(
          (layer) =>
            layer.type === "line" &&
            /^(path|service-road|minor-road|medium-road|major-road|highway-road|ferry)$/.test(
              layer.id,
            ),
        )
        .map(({ id }) => id);
      const { clientWidth, clientHeight } = map.getContainer();
      const seen = spots
        .map((spot) => map.project(spot))
        .filter(
          ({ x, y }) => x > 0 && y > 0 && x < clientWidth && y < clientHeight,
        );
      const off = seen.filter(
        ({ x, y }) =>
          !map.queryRenderedFeatures(
            [
              [x - 3, y - 3],
              [x + 3, y + 3],
            ],
            { layers },
          ).length,
      );
      return { seen: seen.length, off: off.length };
    },
    {
      spots: spotsOn(way),
      middle: [(START[0] + GOAL[0]) / 2, (START[1] + GOAL[1]) / 2] as Spot,
    },
  );
}

async function startTheFerry(page: Page) {
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
  await page.locator(".obj-tag").click();
  const card = page.getByRole("region", { name: FERRY });
  await card.getByRole("button", { name: /^Start/ }).click();
  await expect(page.getByText(`${FERRY} started`)).toBeVisible();
  return card;
}

test("the line follows the streets, and the user, with and without a network", async ({
  page,
  context,
}, info) => {
  // Twice they walk another way, and each time it takes up to 15 seconds.
  test.setTimeout(120_000);
  const quiet = quietConsole(page, [
    /Failed to load resource/,
    /FetchEvent\.respondWith received an error: TypeError: Load failed/,
    /Fetch API cannot load/,
  ]);
  const workers: string[] = [];
  let atWork = 0;
  page.on("worker", (worker) => {
    if (!worker.url().includes("route.worker")) return;
    workers.push(worker.url());
    atWork++;
    worker.on("close", () => atWork--);
  });
  const asked: string[] = [];
  page.on("request", (request) =>
    asked.push(`${request.url()} ${request.postData() ?? ""}`),
  );

  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  // Offline later, the tiles come from the service worker.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const straight = between(START, GOAL);
  let way: Spot[] = [];

  await test.step("start: the line lies on the streets, from the user to the goal", async () => {
    await expect(label(page)).toHaveCount(0);
    const card = await startTheFerry(page);
    await expect.poll(() => pointsOfWay(page)).toBeGreaterThan(5);
    const line = await lineOf(page);
    way = line.way;
    expect(between(way[0]!, START)).toBeLessThan(40);
    expect(between(way.at(-1)!, GOAL)).toBeLessThan(40);
    // The bits beside the streets are dots.
    expect(line.dots.map(([from]) => from)).toEqual([START, way.at(-1)]);
    expect(line.dots.map(([, to]) => to)).toEqual([way[0], GOAL]);

    const length = lengthOf([START, ...way, GOAL]);
    expect(length).toBeGreaterThanOrEqual(straight);
    expect(length).toBeLessThan(1.6 * straight);
    // The same length on the line, in the card, in the objective and in the list.
    await expect(label(page)).toHaveText(`${(length / 1000).toFixed(1)} km`);
    const text = (await label(page).textContent())!;
    await expect(card).toContainText(text);
    await expect(page.locator(".obj-tag .m")).toContainText(text);
    await page.goto("/missions");
    await expect(
      page.getByRole("link", { name: new RegExp(`^${FERRY}`) }).first(),
    ).toContainText(text);
    await page.goto("/");
    await expect.poll(() => pointsOfWay(page)).toBeGreaterThan(5);

    const { seen, off } = await offTheStreets(page, way);
    expect(seen).toBeGreaterThan(50);
    expect(off).toBeLessThanOrEqual(seen * 0.02);
  });

  await test.step("it was found beside the page, and nothing is left of it", async () => {
    expect(workers.length).toBeGreaterThan(0);
    await expect.poll(() => atWork).toBe(0);
  });

  await test.step("move along it: what lies behind is gone", async () => {
    const before = metresIn(await label(page).textContent());
    const half = way[Math.floor(way.length / 2)]!;
    await moveTo(page, half);
    await expect
      .poll(async () => between((await lineOf(page)).way[0]!, half))
      .toBeLessThan(2);
    const { way: rest } = await lineOf(page);
    expect(rest.at(-1)).toEqual(way.at(-1));
    expect(rest.length).toBeLessThan(way.length);
    await expect
      .poll(async () => metresIn(await label(page).textContent()))
      .toBeLessThan(before);
    way = rest;
  });

  /** Walks to a street that the way does not use, and waits for a new line. */
  const leave = async (spot: Spot) => {
    const searches = workers.length;
    expect(awayFrom(way, spot)).toBeGreaterThan(100);
    await moveTo(page, spot);
    await expect
      .poll(async () => between((await lineOf(page)).way[0]!, spot), {
        timeout: 30_000,
      })
      .toBeLessThan(40);
    expect(workers.length).toBe(searches + 1);
    way = (await lineOf(page)).way;
    expect(way.length).toBeGreaterThan(5);
    expect(between(way.at(-1)!, GOAL)).toBeLessThan(40);
  };

  await test.step("leave it: a new one is found", async () => {
    await leave([76.2805, 9.982]);
  });

  await test.step("without a network it is found just as well", async () => {
    await context.setOffline(true);
    await leave([76.2795, 9.9755]);
    const { off, seen } = await offTheStreets(page, way);
    expect(off).toBeLessThanOrEqual(seen * 0.02);
    await context.setOffline(false);
  });

  await test.step("nobody was told, and nothing was kept", async () => {
    // As far as the digits tell a corner of the way from every place in the app.
    const secret = [START, ...way.slice(0, -1)].map(([longitude]) =>
      String(longitude).slice(0, 9),
    );
    const kept = await page.evaluate(() =>
      JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
    );
    // The page has to be asking for something, or this proves nothing.
    expect(asked.length).toBeGreaterThan(10);
    for (const spot of secret) {
      expect(asked.filter((request) => request.includes(spot))).toEqual([]);
      expect(kept).not.toContain(spot);
    }
  });
  quiet();
});

test("the line lies under the names in every look, and is gone with the mission", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  const card = await startTheFerry(page);
  await expect.poll(() => pointsOfWay(page)).toBeGreaterThan(5);

  const order = () =>
    page.evaluate(() => {
      const { layers } = window.blipMap.getStyle();
      const at = (id: string) => window.blipMap.getLayersOrder().indexOf(id);
      return {
        street: at("highway-road"),
        mist: at("blip-locked"),
        glow: at("blip-waypoint-glow"),
        line: at("blip-waypoint-line"),
        name: at(layers.find(({ type }) => type === "symbol")!.id),
        land: window.blipMap.getPaintProperty("land", "background-color"),
      };
    });
  await page.goto("/settings");
  await expect.poll(() => pointsOfWay(page)).toBeGreaterThan(5);
  // All in one visit, so the same map changes from one look to the next.
  for (const [look, style] of Object.entries({
    Day: day,
    Sunset: sunset,
    Night: night,
  })) {
    await page.getByRole("radio", { name: look }).click();
    await expect
      .poll(async () => (await order()).land)
      .toBe(style.layers[0]!.paint["background-color"]);
    const { street, mist, glow, line, name } = await order();
    expect([street, mist, glow, line, name]).toEqual(
      [street, mist, glow, line, name].toSorted((a, b) => a - b),
    );
    expect(street).toBeGreaterThan(0);
  }

  await page.goto("/");
  await expect(label(page)).toHaveCount(1);
  await page.locator(".obj-tag").click();
  // The card ignores a tap right after a change, and the clock stands still here.
  await setSampleTime(page, "2026-12-28T06:30");
  await card.getByRole("button", { name: /^Done/ }).click();
  await expect.poll(() => pointsOfWay(page)).toBe(0);
  await expect(label(page)).toHaveCount(0);
});
