import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { Map as MapLibreMap } from "maplibre-gl";

import { expectAccessible, quietConsole, signIn } from "../helpers/app";

declare global {
  interface Window {
    /** Only in the build with the mock server. */
    blipMap: MapLibreMap;
    /** What the app asked for since `listen`. */
    asked: { method: string; url: string; body: string }[];
  }
}

/** A valley in the Alps, which the tests have a file for. Nobody knows its towns yet. */
const VALLEY = "areas/10-542-361-20261224.pmtiles";
const IN_VALLEY: [number, number] = [10.72, 46.68];
/** Another part of it, that is on no screen before. */
const ELSEWHERE: [number, number] = [10.6, 46.6];
/** What it is called once it is unlocked: its biggest town. */
const TOWN = "Schlanders - Silandro";
const HOME = "areas/10-728-483-20261224.pmtiles";

/** The mock server is done after the app has asked three times, every 2 s. */
const CUT = { timeout: 15_000 };

/** Without a connection the browser logs each request that fails. */
const OFFLINE = [
  /Failed to load resource/,
  /FetchEvent\.respondWith received an error: TypeError: Load failed/,
  /Fetch API cannot load/,
];

/** The app with the map over a place on Earth. Only the sample world is unlocked. */
async function openAt(
  page: Page,
  info: TestInfo,
  center = IN_VALLEY,
  zoom = 12,
) {
  await page.route("**/config.json", (route) =>
    route.fulfill({
      json: {
        api_url: "",
        map_center: { longitude: center[0], latitude: center[1] },
        map_zoom: zoom,
      },
    }),
  );
  await signIn(page, info);
  await page.waitForFunction(() => window.blipMap?.isSourceLoaded("base"));
}

/** Nothing is cut until `letCut`, however long a slow machine takes to look. */
const holdCuts = (page: Page) =>
  page.evaluate(() => sessionStorage.setItem("blip.mock.hold", "yes"));
const letCut = (page: Page) =>
  page.evaluate(() => sessionStorage.removeItem("blip.mock.hold"));

/** Moves without a flight, and waits until nothing of the old view is drawn. */
const goTo = (page: Page, center: [number, number], zoom = 12) =>
  page.evaluate(
    (to) =>
      new Promise<void>((resolve) => {
        window.blipMap.once("idle", () => resolve());
        window.blipMap.jumpTo(to);
        window.blipMap.triggerRepaint();
      }),
    { center, zoom },
  );

/** How many streets are drawn. */
const streets = (page: Page) =>
  page.evaluate(() => {
    const map = window.blipMap;
    const layers = ["major-road", "medium-road", "minor-road", "highway-road"];
    return map.areTilesLoaded()
      ? map.queryRenderedFeatures({ layers }).length
      : 0;
  });

/** The map files that are whole on this device. */
const kept = (page: Page) =>
  page.evaluate(async () =>
    (await (await caches.open("blip-map-files-v1")).keys())
      .map(({ url }) => new URL(url).pathname.replace("/tiles/", ""))
      .sort(),
  );

/** The mock server answers in the page, so the page has to write down what it is asked. */
const listen = (page: Page) =>
  page.evaluate(() => {
    const answer = window.fetch;
    window.asked = [];
    window.fetch = async (input, init) => {
      const request = new Request(input, init);
      window.asked.push({
        method: request.method,
        url: request.url,
        body: await request.clone().text(),
      });
      return answer(input, init);
    };
  });

/** For the evidence: BLIP_SHOTS=<folder> npx playwright test area */
async function shot(page: Page, info: TestInfo, name: string) {
  const folder = process.env.BLIP_SHOTS;
  if (folder)
    await page.screenshot({
      path: `${folder}/3j-${name}-${info.project.name}.jpg`,
      quality: 80,
    });
}

const pill = (page: Page) => page.getByRole("button", { name: /^Unlock / });

test("unlock locked ground, and have it without a connection", async ({
  page,
  context,
}, info) => {
  const quiet = quietConsole(page, OFFLINE);
  await openAt(page, info);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  expect(await streets(page)).toBe(0);

  await test.step("one pill offers it", async () => {
    await expect(pill(page)).toHaveText("Unlock this area");
    const box = await pill(page).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(48);
    await expectAccessible(page);
    await shot(page, info, "offer");
  });

  await test.step("a tap asks for it, and the streets light up", async () => {
    await listen(page);
    await holdCuts(page);
    await pill(page).click();
    await expect(page.getByText("Unlocking", { exact: true })).toBeVisible();
    await expect(pill(page)).toBeHidden();
    await expectAccessible(page);
    // Both are there for a moment only, so somebody has to look from the start.
    await Promise.all([
      page.waitForFunction(() => window.blipMap.getLayer("blip-lights")),
      page.getByText(/ unlocked$/).waitFor(),
      letCut(page),
    ]);
    await shot(page, info, "lights");
    await expect.poll(() => streets(page)).toBeGreaterThan(5);
    await expect(page.getByText(/ unlocked$/)).toBeHidden();
    // The light goes out again, and nothing is left of it.
    await page.waitForFunction(() => !window.blipMap.getLayer("blip-lights"));
  });

  await test.step("it comes to this device whole", async () => {
    await expect.poll(() => kept(page)).toContain(VALLEY);
    await shot(page, info, "open");
  });

  await test.step("nothing was asked for but areas and map files", async () => {
    const asked = await page.evaluate(() => window.asked);
    const api = asked.filter(({ url }) => url.includes("/api/"));
    const paths = api.map(({ url }) => new URL(url).pathname);
    expect(paths.filter((path) => !path.startsWith("/api/v1/area/"))).toEqual(
      [],
    );
    const files = asked.filter(({ url }) => !url.includes("/api/"));
    for (const { url } of files) expect(url).toMatch(/\/tiles\/.*\.pmtiles$/);
    // The cell, and what it is called. Never where the map looks.
    expect(api.filter(({ body }) => body).map(({ body }) => body)).toEqual([
      '{"cell":"10/542/361","name":""}',
      `{"name":"${TOWN}"}`,
    ]);
    for (const { url } of asked) expect(url).not.toMatch(/\d\.\d/);
  });

  await test.step("without a connection it is there, also where nobody looked", async () => {
    await context.setOffline(true);
    await page.reload();
    await page.waitForFunction(() => window.blipMap?.isSourceLoaded("base"));
    for (const center of [IN_VALLEY, ELSEWHERE]) {
      await goTo(page, center);
      await expect.poll(() => streets(page)).toBeGreaterThan(5);
    }
    // The service worker gives parts of it too.
    const part = await page.evaluate(async (file) => {
      const answer = await fetch(`/tiles/${file}`, {
        headers: { range: "bytes=0-6" },
      });
      return [answer.status, await answer.text()];
    }, VALLEY);
    expect(part).toEqual([206, "PMTiles"]);
    // The ground next to it is locked, and can't be unlocked now.
    await goTo(page, [13, 46.68]);
    await expect(page.getByText("Unlocking needs a connection")).toBeVisible();
    await expect(pill(page)).toBeHidden();
    await shot(page, info, "offline");
  });

  await context.setOffline(false);
  quiet();
});

test("a failed area says why, and works on the second try", async ({
  page,
}, info) => {
  const quiet = quietConsole(page);
  // With less motion, nothing lights up either.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openAt(page, info);
  await page.evaluate(() =>
    sessionStorage.setItem(
      "blip.mock.area",
      JSON.stringify([{ body: { state: "failed", error: "no_space" } }]),
    ),
  );
  await pill(page).click();
  const note = page.getByRole("status").filter({ hasText: "didn't unlock" });
  await expect(note).toBeVisible(CUT);
  await expect(note).toContainText("Your server has no space left.");
  await expectAccessible(page);
  await shot(page, info, "failed");
  expect(await streets(page)).toBe(0);

  await note.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Unlocking", { exact: true })).toBeVisible();
  await expect.poll(() => streets(page), CUT).toBeGreaterThan(5);
  expect(
    await page.evaluate(() => !!window.blipMap.getLayer("blip-lights")),
  ).toBe(false);
  quiet();
});

test("moving around the world asks for nothing", async ({ page }, info) => {
  const quiet = quietConsole(page);
  await openAt(page, info, [-0.12, 51.5], 11);
  // The map of the world knows the big cities.
  await expect(pill(page)).toHaveText("Unlock London");
  await listen(page);
  for (const [center, zoom] of [
    [[-0.12, 51.5], 8.5],
    [[-30, 40], 4],
    [[31.25, 30.05], 8.9],
  ] as const) {
    await goTo(page, [...center], zoom);
    await expect(pill(page)).toBeHidden();
  }
  await goTo(page, [31.25, 30.05], 11);
  await expect(pill(page)).toHaveText("Unlock Cairo");
  // At home there is nothing to unlock.
  await goTo(page, [76.26, 9.97], 12);
  await expect(pill(page)).toBeHidden();
  const asked = await page.evaluate(() => window.asked);
  expect(asked.filter(({ url }) => url.includes("area"))).toEqual([]);
  quiet();
});

test("the list: sizes, another home, and one less", async ({ page }, info) => {
  const quiet = quietConsole(page);
  await openAt(page, info);
  await pill(page).click();
  await expect
    .poll(() => kept(page), CUT)
    .toEqual([VALLEY, HOME, "world.pmtiles"]);

  await page.goto("/settings");
  await page.getByRole("link", { name: "Map areas" }).click();
  await expect(page).toHaveURL(/\/settings\/areas$/);
  const sheet = page.getByRole("region", { name: "Map areas" });
  const row = (name: string) =>
    sheet.getByRole("listitem").filter({ hasText: name });

  await test.step("each has a size, and is on this device", async () => {
    await expect(row(TOWN)).toContainText("6.1 MB, on this device");
    await expect(row("Harbour city")).toContainText("15 MB, on this device");
    await expect(
      sheet.getByText("21 MB in all, 21 MB on this device"),
    ).toBeVisible();
    for (const button of await sheet.getByRole("button").all()) {
      const box = await button.boundingBox();
      expect(
        Math.round(Math.min(box!.width, box!.height)),
      ).toBeGreaterThanOrEqual(44);
    }
    await expectAccessible(page);
    await shot(page, info, "list");
  });

  await test.step("only what is not home can be removed", async () => {
    const remove = (name: string) =>
      sheet.getByRole("button", { name: `Remove ${name}` });
    const makeHome = async (name: string) => {
      await sheet
        .getByRole("button", { name: `Make ${name} the home area` })
        .click();
      await expect(
        sheet.getByRole("button", { name: `${name} is the home area` }),
      ).toBeVisible();
    };
    await expect(remove("Harbour city")).toBeHidden();
    await makeHome(TOWN);
    await expect(remove("Harbour city")).toBeVisible();
    await expect(remove(TOWN)).toBeHidden();
    await makeHome("Harbour city");
    await remove(TOWN).click();
  });

  await test.step("removing takes it from the device too", async () => {
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText(`Remove ${TOWN}?`);
    await expectAccessible(page);
    await shot(page, info, "remove");
    await question.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(row(TOWN)).toBeHidden();
    await expect.poll(() => kept(page)).toEqual([HOME, "world.pmtiles"]);
    const pieces = await page.evaluate(async (file) => {
      const cache = await caches.open("blip-tiles-v1");
      return (await cache.keys()).filter(({ url }) => url.includes(file))
        .length;
    }, VALLEY);
    expect(pieces).toBe(0);
  });

  await test.step("the ground is locked again, and can come back", async () => {
    // In the same visit, so nothing may hold on to the file that is gone.
    await sheet.getByRole("button", { name: "Close" }).click();
    await goTo(page, IN_VALLEY);
    expect(await streets(page)).toBe(0);
    await pill(page).click();
    await expect.poll(() => streets(page), CUT).toBeGreaterThan(5);
    await expect.poll(() => kept(page)).toContain(VALLEY);
    await page.goto("/settings/areas");
    await expect(row(TOWN)).toContainText("6.1 MB, on this device");
  });

  quiet();
});

test("what the browser deleted is noticed, once", async ({ page }, info) => {
  const quiet = quietConsole(page);
  await openAt(page, info, [76.26, 9.97]);
  await expect.poll(() => kept(page)).toEqual([HOME, "world.pmtiles"]);
  const deleteAndReopen = async () => {
    await page.evaluate(() => caches.delete("blip-map-files-v1"));
    await page.reload();
  };
  const note = page.getByRole("status").filter({ hasText: "1 area gone" });

  await deleteAndReopen();
  await expect(note).toBeVisible();
  await expectAccessible(page);
  await shot(page, info, "lost");
  // The world comes back by itself, and the area after a yes.
  await expect.poll(() => kept(page)).toEqual(["world.pmtiles"]);
  await note.getByRole("button", { name: "Load" }).click();
  await expect(note).toBeHidden();
  await expect(page.getByText("Harbour city is on this device")).toBeVisible();
  expect(await kept(page)).toEqual([HOME, "world.pmtiles"]);

  await deleteAndReopen();
  await note.getByRole("button", { name: "Not now" }).click();
  await expect(note).toBeHidden();
  await page.reload();
  await expect.poll(() => kept(page)).toEqual(["world.pmtiles"]);
  await expect(note).toBeHidden();
  // It is still unlocked, and the list says where it is.
  await page.goto("/settings/areas");
  await expect(page.getByText("15 MB, not on this device")).toBeVisible();
  quiet();
});
