import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { Point } from "geojson";
import type { Map as MapLibreMap } from "maplibre-gl";

import day from "../../../docs/design/map-day.json" with { type: "json" };
import night from "../../../docs/design/map-night.json" with { type: "json" };
import sunset from "../../../docs/design/map-sunset.json" with { type: "json" };
import {
  quietConsole,
  settled,
  settledMap,
  shareChanged,
  signIn,
} from "../helpers/app";

declare global {
  interface Window {
    /** Only in the build with the mock server. */
    blipMap: MapLibreMap;
  }
}

/** Two neighbouring areas in the Alps. The border between them is at `BORDER`. */
const WEST = "10/542/361";
const EAST = "10/543/361";
const BORDER = (543 / 1024) * 360 - 180;
const LATITUDE = 46.68;

/** Takes away everything but the map. Hiding a sheet would fade it out first. */
const MAP_ONLY =
  ".haze, .mk-wrap, .wp, .edge, .me, .top, .bottom, .side, .board, .sheet, footer, [data-sonner-toaster] { display: none !important }";

interface View {
  center: [longitude: number, latitude: number];
  zoom: number;
  pitch?: number;
}

/** Opens the app at a spot on Earth. No city file: only areas are unlocked. */
async function openAt(page: Page, { center, zoom }: View, folder = "/tiles/") {
  await page.route("**/config.json", (route) =>
    route.fulfill({
      json: {
        api_url: "",
        tiles_base: folder,
        map_center: { longitude: center[0], latitude: center[1] },
        map_zoom: zoom,
      },
    }),
  );
}

/** Signs in, and opens the app again with these areas on the mock server. */
async function withAreas(
  page: Page,
  info: TestInfo,
  areas: Record<string, "ready" | "waiting">,
) {
  await signIn(page, info);
  // Leaving while the map still starts makes Safari's engine log an error.
  await page.waitForFunction(
    () => sessionStorage.getItem("blip.mock.state") && window.blipMap?.loaded(),
  );
  await page.evaluate((wanted) => {
    const state = JSON.parse(sessionStorage.getItem("blip.mock.state")!);
    const [first] = state.areas;
    state.areas = Object.entries(wanted).map(([cell, how], i) => ({
      ...first,
      id: `40000000-0000-4000-8000-00000000001${i}`,
      cell,
      state: how,
      // Asked for just now.
      modified_date: new Date().toISOString(),
      file:
        how === "ready"
          ? `areas/${cell.replaceAll("/", "-")}-20261224.pmtiles`
          : null,
    }));
    sessionStorage.setItem("blip.mock.state", JSON.stringify(state));
    // What waits stays so until the test takes this away.
    sessionStorage.setItem("blip.mock.hold", "yes");
    localStorage.removeItem("blip.queries");
  }, areas);
  await page.reload();
  await page.waitForFunction(() => window.blipMap?.isSourceLoaded("base"));
}

/** Moves the map without a flight, and waits until it is drawn. */
const goTo = (page: Page, view: View) =>
  page.evaluate(
    (to) =>
      new Promise<void>((resolve) => {
        // Safari's engine shows a frame a moment after it is drawn.
        window.blipMap.once("idle", () =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        window.blipMap.jumpTo(to);
        window.blipMap.triggerRepaint();
      }),
    { pitch: 0, ...view },
  );

/** Takes the mist off the map, to see what it does. */
const withoutMist = (page: Page) =>
  page.evaluate(() => void window.blipMap.removeLayer("blip-locked"));

/** How many streets of the detail are drawn. */
const streets = (page: Page) =>
  page.evaluate(
    () =>
      window.blipMap.queryRenderedFeatures({
        layers: ["major-road", "medium-road", "minor-road", "highway-road"],
      }).length,
  );

/** The mean colour of a square of the map, at a share of its width and height. */
async function colourAt(page: Page, x: number, y: number) {
  const { width, height } = page.viewportSize()!;
  const picture = await page.screenshot({
    clip: { x: width * x - 20, y: height * y - 20, width: 40, height: 40 },
    style: MAP_ONLY,
  });
  return page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes]));
    const context = new OffscreenCanvas(1, 1).getContext("2d")!;
    context.drawImage(image, 0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  }, picture.toString("base64"));
}
const difference = (a: number[], b: number[]) =>
  Math.hypot(...a.map((value, i) => value - b[i]!));

const PLACES: Record<string, [number, number]> = {
  "an unlocked valley": [10.75, 46.68],
  "a city that is locked": [4.84, 45.76],
  "a locked coast": [-1.6, 48.75],
  "the middle of an ocean": [-150, 0.5],
  "the far north": [25, 80],
  "the date line": [179.99, -17],
};

for (const [name, center] of Object.entries(PLACES))
  test(`no view of ${name} is empty`, async ({ page }, info) => {
    const quiet = quietConsole(page);
    await openAt(page, { center, zoom: 3 });
    await withAreas(page, info, { [WEST]: "ready" });
    for (const zoom of [1, 3, 6, 9, 12, 15, 17, 20]) {
      await goTo(page, { center, zoom });
      const bare = await page.evaluate(() => {
        const map = window.blipMap;
        const { clientWidth, clientHeight } = map.getContainer();
        const layers = ["earth", "water"].flatMap((id) => [
          id,
          `blip-world-${id}`,
        ]);
        // The small world of the tests ends at zoom 2. Its coast is rough, and
        // leaves a gap between land and water, where the colour of land shows.
        const near = Math.min(20, Math.max(2, 2 ** (map.getZoom() - 5)));
        const found: string[] = [];
        for (let x = 20; x < clientWidth; x += 50)
          for (let y = 20; y < clientHeight; y += 50) {
            const box: [[number, number], [number, number]] = [
              [x - near, y - near],
              [x + near, y + near],
            ];
            if (!map.queryRenderedFeatures(box, { layers }).length)
              found.push(`${x},${y}`);
          }
        return found;
      });
      expect(bare, `zoom ${zoom}`).toEqual([]);
    }
    quiet();
  });

test("locked ground looks locked in every look of the map", async ({
  page,
}, info) => {
  const quiet = quietConsole(page);
  const center: [number, number] = [BORDER, LATITUDE];
  await openAt(page, { center, zoom: 11 });
  await withAreas(page, info, { [WEST]: "ready" });
  await page.goto("/settings");
  await page.waitForFunction(() => window.blipMap?.isSourceLoaded("base"));
  // All in one visit, so the same map changes from one look to the next.
  for (const [look, style] of Object.entries({
    Day: day,
    Sunset: sunset,
    Night: night,
  })) {
    await page.getByRole("radio", { name: look }).click();
    // The style is a file of its own, so the map changes a moment later.
    await expect
      .poll(() =>
        page.evaluate(() =>
          window.blipMap.getPaintProperty("land", "background-color"),
        ),
      )
      .toBe(style.layers[0]!.paint["background-color"]);
    await goTo(page, { center, zoom: 11 });
    expect(
      await page.evaluate(() => !!window.blipMap.getLayer("blip-locked")),
    ).toBe(true);
    // A quarter of the screen to each side of the border.
    const open = await colourAt(page, 0.25, 0.5);
    const locked = await colourAt(page, 0.75, 0.5);
    expect(difference(open, locked), look).toBeGreaterThan(30);
  }
  // It is the mist that makes the difference, and it can be taken away.
  const misty = await colourAt(page, 0.75, 0.5);
  await withoutMist(page);
  await goTo(page, { center, zoom: 11 });
  await expect
    .poll(async () => difference(misty, await colourAt(page, 0.75, 0.5)))
    .toBeGreaterThan(30);
  quiet();
});

test("an area that is cut appears without a reload, and joins its neighbour", async ({
  page,
}, info) => {
  const quiet = quietConsole(page);
  const center: [number, number] = [BORDER + 0.05, LATITUDE];
  await openAt(page, { center, zoom: 12.5 });
  await withAreas(page, info, { [WEST]: "ready", [EAST]: "waiting" });
  await page.evaluate(() => Object.assign(window, { sameVisit: true }));

  await test.step("it is locked while it waits", async () => {
    await page.evaluate((to) => window.blipMap.jumpTo(to), {
      center,
      zoom: 12.5,
      pitch: 0,
    });
    await expect
      .poll(() => page.evaluate(() => window.blipMap.areTilesLoaded()))
      .toBe(true);
  });

  await test.step("then its streets are there, and the mist is gone", async () => {
    const before = await colourAt(page, 0.75, 0.5);
    const seen = await streets(page);
    await page.evaluate(() => sessionStorage.removeItem("blip.mock.hold"));
    // After a minute the app asks only every 15 seconds.
    await expect
      .poll(() => streets(page), { timeout: 40_000 })
      .toBeGreaterThan(seen);
    await settledMap(page);
    expect(difference(before, await colourAt(page, 0.75, 0.5))).toBeGreaterThan(
      30,
    );
    expect(await page.evaluate(() => "sameVisit" in window)).toBe(true);
  });

  await test.step("no edge is left where the two meet", async () => {
    // Which of two names fits depends on what was drawn before.
    await page.evaluate(() => {
      const map = window.blipMap;
      for (const { id, type } of map.getStyle().layers)
        if (type === "symbol") map.setLayoutProperty(id, "visibility", "none");
    });
    const { width, height } = page.viewportSize()!;
    const clip = {
      x: width / 2 - 40,
      y: height / 2 - 10,
      width: 80,
      height: 20,
    };
    const pictures = async () => {
      const drawn: Buffer[] = [];
      for (const zoom of [9, 11.5, 14]) {
        await goTo(page, { center: [BORDER, LATITUDE], zoom });
        drawn.push(
          await settled(() => page.screenshot({ clip, style: MAP_ONLY })),
        );
      }
      return drawn;
    };
    const joined = await pictures();
    await withoutMist(page);
    const bare = await pictures();
    // There was no mist in the middle, so nothing changes when it goes.
    for (const [i, picture] of joined.entries())
      expect(await shareChanged(page, picture, bare[i]!)).toBeLessThan(0.01);
  });

  quiet();
});

test("no name stands twice", async ({ page }, info) => {
  const quiet = quietConsole(page);
  const center: [number, number] = [BORDER, LATITUDE];
  await openAt(page, { center, zoom: 5 });
  await withAreas(page, info, { [WEST]: "ready", [EAST]: "ready" });
  let names = 0;
  for (const zoom of [5, 6.5, 8, 9.5, 11]) {
    await goTo(page, { center, zoom });
    const drawn = await page.evaluate(() =>
      window.blipMap
        .queryRenderedFeatures({
          layers: ["city-label", "blip-world-city-label"],
        })
        .map(({ properties, geometry }) => ({
          name: String(properties["name:en"] ?? properties.name),
          at: (geometry as Point).coordinates as [number, number],
        })),
    );
    names += drawn.length;
    // Two towns can share a name, but not within some 20 km. The same name of
    // two tiles is one name.
    const twice = drawn.filter(({ name, at }, i) =>
      drawn
        .slice(0, i)
        .some(
          (other) =>
            other.name === name &&
            Math.hypot(other.at[0] - at[0], other.at[1] - at[1]) > 0.0005 &&
            Math.hypot(other.at[0] - at[0], other.at[1] - at[1]) < 0.2,
        ),
    );
    expect(twice, `zoom ${zoom}`).toEqual([]);
  }
  expect(names).toBeGreaterThan(10);
  quiet();
});

test("without the world file the app says so, and the missions work", async ({
  page,
}, info) => {
  const quiet = quietConsole(page, [/Failed to load resource.*404/]);
  await openAt(page, { center: [0, 0], zoom: 3 }, "/tiles/nowhere/");
  await signIn(page, info);
  const notice = page
    .getByRole("status")
    .filter({ hasText: "The map didn't load. Your missions still work." });
  await expect(notice).toBeVisible();
  // It is asked for again, and it is still not there.
  const again = page.waitForResponse(/nowhere\/world\.pmtiles/);
  await notice.getByRole("button", { name: "Try again" }).click();
  expect((await again).status()).toBe(404);
  await expect(notice).toBeVisible();
  await expect(page.locator(".obj-tag")).toBeVisible();
  quiet();
});
