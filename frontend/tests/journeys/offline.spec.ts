import { expect, test, type Page } from "@playwright/test";
import type { Map as MapLibreMap } from "maplibre-gl";

import {
  markers,
  quietConsole,
  setSampleTime,
  settledMap,
  shareChanged,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

declare global {
  interface Window {
    /** Only in the build with the mock server. */
    blipMap: MapLibreMap;
  }
}

const FERRY = "Catch the ferry";
const docked = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024;

test("offline: the map, the missions and the plain line stay, and changes wait", async ({
  page,
  context,
}, info) => {
  // With the network cut, the browser logs each request that fails, with its own
  // words and those of the service worker. Nothing else is allowed.
  const quiet = quietConsole(page, [
    /Failed to load resource/,
    /FetchEvent\.respondWith received an error: TypeError: Load failed/,
    /Fetch API cannot load/,
  ]);
  // Directions open a map in a new tab. The test stays in the app.
  await page
    .context()
    .route("https://www.google.com/**", (route) => route.abort());
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
  // The app shell is kept by the service worker, so the page can open with no network.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  // One visit has to be enough for the map. Its first pieces are asked for again
  // when the service worker takes over, so wait until the cache rests.
  await settledMap(page);
  const kept = () =>
    page.evaluate(
      async () => (await (await caches.open("blip-tiles-v1")).keys()).length,
    );
  let last = -1;
  await expect
    .poll(
      async () => {
        const now = await kept();
        const rests = now > 0 && now === last;
        last = now;
        return rests;
      },
      { intervals: [400] },
    )
    .toBe(true);
  // The world comes whole, after the first map is drawn, and so does the area.
  await expect
    .poll(() =>
      page.evaluate(async () =>
        (await (await caches.open("blip-map-files-v1")).keys())
          .map(({ url }) => new URL(url).pathname)
          .sort(),
      ),
    )
    .toEqual([
      "/tiles/areas/10-728-483-20261224.pmtiles",
      "/tiles/world.pmtiles",
    ]);
  // A part of the map that no panel covers, before and after.
  const clip = docked(page)
    ? { x: 400, y: 300, width: 900, height: 360 }
    : { x: 0, y: 260, width: 300, height: 320 };
  const online = await page.screenshot({ clip });

  await context.setOffline(true);
  await page.reload();

  await test.step("the map is drawn as before, from what one visit kept", async () => {
    await expect
      .poll(async () =>
        shareChanged(page, online, await page.screenshot({ clip })),
      )
      .toBeLessThan(0.01);
  });

  await test.step("the rest of the world is there too, where nobody has looked", async () => {
    const home = await page.evaluate(() => ({
      center: window.blipMap.getCenter().toArray(),
      zoom: window.blipMap.getZoom(),
      pitch: window.blipMap.getPitch(),
    }));
    const visit = (view: object) =>
      page.evaluate(
        (to) =>
          new Promise<number>((resolve) => {
            const map = window.blipMap;
            map.once("idle", () =>
              resolve(
                map.queryRenderedFeatures({
                  layers: ["blip-world-earth", "blip-world-water"],
                }).length,
              ),
            );
            map.jumpTo(to);
            map.triggerRepaint();
          }),
        view,
      );
    for (const center of [
      [-74, 40.7],
      [-150, 0.5],
      [18.4, -33.9],
    ])
      for (const zoom of [2, 6, 13])
        expect(
          await visit({ center, zoom, pitch: 0 }),
          `${center.join()} at zoom ${zoom}`,
        ).toBeGreaterThan(0);
    await visit(home);
  });

  await test.step("reading works, and the plain line says what is next", async () => {
    await expect(page.locator(".obj-tag .t")).toHaveText(FERRY);
    await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
    await expect(page.locator("p.brief")).toHaveText(
      "Next: Catch the ferry, 6:40 AM",
    );
  });

  await test.step("the bar says why it is off, and everything else works", async () => {
    await expect(
      page.getByRole("status").filter({
        hasText: "Offline. Blip can't answer now.",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Tell me what to do" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Talk to Blip" }),
    ).toBeDisabled();

    await page.locator(".obj-tag").click();
    await expect(page).toHaveURL(
      /\/missions\/20000000-0000-4000-8000-000000000001/,
    );
    const card = page.getByRole("region", { name: FERRY });
    for (const name of [/^Start/, /^Done/, "Skip", "Delete"])
      await expect(card.getByRole("button", { name })).toBeEnabled();
    await card.getByRole("link", { name: "Edit" }).click();
    await expect(
      page.getByText("Offline. Changes are sent later."),
    ).toBeVisible();
    await page.getByLabel("Notes").fill("The early one");
    await page.getByRole("button", { name: "Save mission" }).click();
    await expect(page.getByText(`${FERRY} saved`)).toBeVisible();
    await expect(page.getByText("1 change will be sent.")).toBeVisible();
  });

  await test.step("the network returns, and the change goes without a reload", async () => {
    await context.setOffline(false);
    await expect(page.getByText("Offline.")).toBeHidden();
    await expect(page.getByText("1 change will be sent.")).toBeHidden();
    expect(
      await page.evaluate(
        () =>
          (
            JSON.parse(sessionStorage.getItem("blip.mock.state") ?? "") as {
              missions: { notes: string }[];
            }
          ).missions.filter(({ notes }) => notes === "The early one").length,
      ),
    ).toBe(1);
    const card = page.getByRole("region", { name: FERRY });
    await expect(card.getByRole("button", { name: /^Start/ })).toBeEnabled();
    await card.getByRole("button", { name: /^Start/ }).click();
    await expect(page.getByText(`${FERRY} started`)).toBeVisible();
    await expect(card.getByRole("status")).toHaveText(/^On the way/);
  });

  quiet();
});
