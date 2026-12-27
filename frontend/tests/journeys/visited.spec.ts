import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { FeatureCollection } from "geojson";
import type { Map as MapLibreMap } from "maplibre-gl";
import { readFile } from "node:fs/promises";

import sampleWorld from "../../../docs/contracts/sample-world.json" with { type: "json" };
import expected from "../../src/map/visited/expectedCells.json" with { type: "json" };
import walk from "../fixtures/tracks/walk.json" with { type: "json" };
import {
  expectAccessible,
  markers,
  quietConsole,
  settledMap,
  shareChanged,
  signIn,
} from "../helpers/app";

interface Spy {
  /** The newest position of each watch of the page. */
  seen: Map<number, string>;
  notices: string[];
  /** When the cells of an area were written, by the clock of the page. */
  writes: number[];
}
declare global {
  interface Window {
    /** Only in the build with the mock server. */
    blipMap: MapLibreMap;
    visitedSpy: Spy;
    noteSent: (text: string) => Promise<void>;
  }
}

/** Seconds between two positions of the track that are played. */
const STEP = 3;
/** Second, latitude, longitude, accuracy. */
type Fix = [number, number, number, number];
const FIXES = (walk.fixes as Fix[]).filter(([second]) => second % STEP === 0);
const CELLS = expected.walk_every_third;

const place = (key: string) => {
  const { latitude, longitude, name } = sampleWorld.places.find(
    (one) => one.key === key,
  )!;
  return { latitude, longitude, name };
};
const [MARKET, GALLERY] = [place("market"), place("gallery")];

/** Any latitude or longitude of the sample world. */
const COORDINATE = /\b(9\.9[5-9]\d|76\.2[3-9]\d)/;
/** The column or the row of any cell of the sample world, or of its area. */
const CELL = /\b(1865[6-9]\d|1866[0-3]\d|1237[4-9]\d)\b|\b728\b.{0,3}\b483\b/;
/** The file of the area, whose name comes from the server's own list. */
const AREA_FILE = /\/tiles\/areas\/10-728-483-\d+\.pmtiles/g;

const settings = (page: Page) => page.getByRole("region", { name: "Settings" });
const visited = (page: Page) =>
  page.getByRole("region", { name: "Where you've been" });
const layers = ["blip-visited-land", "blip-visited-water"];

/**
 * Notes everything that leaves the page, from its first line on, and also after
 * a reload. The API answers inside the page, so the browser alone sees too little.
 */
async function noteEverythingSent(page: Page) {
  const sent: string[] = [];
  await page.exposeFunction("noteSent", (text: string) => sent.push(text));
  await page.addInitScript(() => {
    const note = (...parts: unknown[]) => void window.noteSent(parts.join(" "));
    // Whoever takes the place of `fetch` later, such as the mock, is noted too.
    const noted =
      (inner: typeof fetch): typeof fetch =>
      async (input, init) => {
        const request = new Request(input, init);
        const headers = JSON.stringify([...request.headers]);
        const body = await request.clone().text();
        note(request.method, request.url, headers, body);
        return inner(input, init);
      };
    let current = window.fetch.bind(window);
    Object.defineProperty(window, "fetch", {
      get: () => noted(current),
      set: (next: typeof fetch) => (current = next),
    });
    const { open, send } = XMLHttpRequest.prototype;
    XMLHttpRequest.prototype.open = function (...args: unknown[]) {
      note("XHR", ...args);
      return open.apply(this, args as never);
    };
    XMLHttpRequest.prototype.send = function (body) {
      note("XHR", String(body));
      return send.call(this, body as XMLHttpRequestBodyInit);
    };
    const beacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, data) => {
      note("beacon", url, String(data));
      return beacon(url, data);
    };
  });
  // The network itself, with the service worker where the browser shows it.
  page.context().on("request", (request) => {
    const headers = JSON.stringify(request.headers());
    sent.push(`${request.url()} ${headers} ${request.postData() ?? ""}`);
  });
  page.on("websocket", (socket) => {
    sent.push(socket.url());
    socket.on("framesent", ({ payload }) => sent.push(String(payload)));
  });
  return sent;
}

/** Positions get the time of the page, which lives in the sample world. */
async function spyOnPage(page: Page) {
  await page.addInitScript(() => {
    const spy: Spy = { seen: new Map(), notices: [], writes: [] };
    window.visitedSpy = spy;
    const { watchPosition, clearWatch } = Geolocation.prototype;
    Geolocation.prototype.watchPosition = function (found, ...rest) {
      const restamped = ({ coords }: GeolocationPosition) => {
        spy.seen.set(watch, `${coords.latitude},${coords.longitude}`);
        found({ coords, timestamp: Date.now() } as GeolocationPosition);
      };
      const watch = watchPosition.call(this, restamped, ...rest);
      return watch;
    };
    // Who stops hears of no other position, so nobody waits for that.
    Geolocation.prototype.clearWatch = function (watch) {
      spy.seen.delete(watch);
      clearWatch.call(this, watch);
    };
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.transaction.db.name === "blip-visited" && this.name === "cells")
        spy.writes.push(Date.now());
      return put.apply(this, args);
    };
    new MutationObserver((records) => {
      for (const { addedNodes } of records)
        for (const node of addedNodes)
          if (node instanceof Element)
            for (const title of node.querySelectorAll("[data-title]"))
              spy.notices.push(title.textContent ?? "");
    }).observe(document, { childList: true, subtree: true });
  });
}
const discoveries = (page: Page) =>
  page.evaluate(() =>
    window.visitedSpy.notices.filter((text) => text.startsWith("Discovered")),
  );

async function moveTo(page: Page, [, latitude, longitude, accuracy]: Fix) {
  await page.context().setGeolocation({ latitude, longitude, accuracy });
  await page.waitForFunction(
    (here) =>
      [...window.visitedSpy.seen.values()].every((spot) => spot === here),
    `${latitude},${longitude}`,
  );
  await page.clock.fastForward(STEP * 1000);
}
/** Stands somewhere for a while, moving a little, as a phone sees it. */
async function standAt(
  page: Page,
  spot: { latitude: number; longitude: number },
) {
  for (let i = 0; i < 4; i++)
    await moveTo(page, [i, spot.latitude + i * 0.00001, spot.longitude, 10]);
}

/** The cells that are saved, by the names of their map tiles. */
const saved = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const opening = indexedDB.open("blip-visited", 1);
        opening.onerror = () => reject(new Error("No database"));
        opening.onsuccess = () => {
          const cells = opening.result
            .transaction("cells")
            .objectStore("cells");
          const names = cells.getAllKeys();
          const lists = cells.getAll();
          lists.onsuccess = () => {
            opening.result.close();
            const found = (lists.result as Uint16Array[]).flatMap((list, i) => {
              const [, x, y] = String(names.result[i]).split("/").map(Number);
              return [...list].map(
                (cell) =>
                  `18/${x! * 256 + (cell % 256)}/${y! * 256 + Math.floor(cell / 256)}`,
              );
            });
            resolve(found.sort());
          };
        };
      }),
  );

/** The map alone, straight down on a spot, without names. */
async function look(page: Page, spot: { latitude: number; longitude: number }) {
  await page.evaluate(
    ([longitude, latitude]) =>
      new Promise<void>((resolve) => {
        const map = window.blipMap;
        for (const { id, type } of map.getStyle().layers)
          if (type === "symbol")
            map.setLayoutProperty(id, "visibility", "none");
        map.once("idle", () => resolve());
        map.jumpTo({ center: [longitude!, latitude!], zoom: 16, pitch: 0 });
        map.triggerRepaint();
      }),
    [spot.longitude, spot.latitude],
  );
  await settledMap(page);
  const { width, height } = page.viewportSize()!;
  return page.screenshot({
    clip: { x: width / 2 - 60, y: height / 2 - 60, width: 120, height: 120 },
    style:
      ".haze, .mk-wrap, .wp, .edge, .me, .top, .bottom, .side, .board, .sheet, footer, [data-sonner-toaster] { display: none !important }",
  });
}

const goTo = (page: Page, path: string) =>
  page.evaluate((to) => window.history.pushState(null, "", to), path);
const isDiscovered = (page: Page, name: string) =>
  page
    .getByRole("region", { name: "Places" })
    .getByRole("link", { name: new RegExp(`^${name}`) })
    .getByText("Discovered", { exact: true });

test("where I go glows on the map, and never leaves this device", async ({
  page,
}, info: TestInfo) => {
  test.setTimeout(180_000);
  const quiet = quietConsole(page);
  const logged: string[] = [];
  page.on("console", (message) => logged.push(message.text()));
  page.on("pageerror", (error) => logged.push(`${error.stack}`));
  const sent = await noteEverythingSent(page);

  const [, latitude, longitude, accuracy] = FIXES[0]!;
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude, longitude, accuracy });
  await page.clock.install({ time: new Date(walk.starts_at) });
  await spyOnPage(page);
  await signIn(page, info);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);

  await test.step("a walk gives exactly the cells of its track, and one notice for each place", async () => {
    for (const fix of FIXES) await moveTo(page, fix);
    await page.clock.fastForward(30_000);
    await expect.poll(() => saved(page)).toEqual(CELLS);
    const names = (await discoveries(page))
      .flatMap((text) => text.replace("Discovered: ", "").split(" and "))
      .sort();
    // Not the market, where the position jumped to for a while.
    expect(names).toEqual([
      "Fishing nets viewpoint",
      "Harbour gallery",
      "Old town post office",
    ]);
  });

  await test.step("the ground there is warmer, under the streets, and nowhere else", async () => {
    const order = await page.evaluate(() => window.blipMap.getLayersOrder());
    const [land, water] = layers.map((id) => order.indexOf(id)) as [
      number,
      number,
    ];
    expect(land).toBeGreaterThan(order.indexOf("landuse-park"));
    expect(land).toBeLessThan(order.indexOf("water"));
    expect(water).toBeGreaterThan(order.indexOf("water"));
    expect(water).toBeLessThan(order.indexOf("service-road"));
    expect(water).toBeLessThan(order.indexOf("blip-locked"));

    const [here, there] = [await look(page, GALLERY), await look(page, MARKET)];
    await page.evaluate(
      (ids) => ids.forEach((id) => window.blipMap.removeLayer(id)),
      layers,
    );
    const [plainHere, plainThere] = [
      await look(page, GALLERY),
      await look(page, MARKET),
    ];
    expect(await shareChanged(page, plainHere, here)).toBeGreaterThan(0.2);
    expect(await shareChanged(page, plainThere, there)).toBeLessThan(0.01);
  });

  await test.step("the place list marks what I have discovered", async () => {
    await goTo(page, "/places");
    await expect(isDiscovered(page, GALLERY.name)).toBeAttached();
    await expect(isDiscovered(page, "Old town post office")).toBeAttached();
    await expect(isDiscovered(page, MARKET.name)).toHaveCount(0);
    await expectAccessible(page);
  });

  await test.step("the settings say how much it is, and a file holds all of it", async () => {
    await goTo(page, "/settings");
    await settings(page)
      .getByRole("link", { name: "Where you've been 0.2 km² discovered" })
      .click();
    await expect(visited(page).getByRole("status")).toHaveText(
      "0.2 km² discovered",
    );
    await expectAccessible(page);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      visited(page).getByRole("button", { name: "Save as a file" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("blip-discovered.geojson");
    const file = JSON.parse(
      await readFile(await download.path(), "utf8"),
    ) as FeatureCollection;
    expect(file.features.map(({ id }) => id).sort()).toEqual(CELLS);
  });

  await test.step("a reload keeps everything", async () => {
    await page.reload();
    await expect(visited(page).getByRole("status")).toHaveText(
      "0.2 km² discovered",
    );
    await page.waitForFunction(
      (ids) => ids.every((id) => window.blipMap?.getLayer(id)),
      layers,
    );
    expect(await saved(page)).toEqual(CELLS);
  });

  await test.step("switched off, nothing new is remembered, also after a reload", async () => {
    const record = visited(page).getByRole("switch", {
      name: "Remember where I go",
    });
    // One more step, so that all who follow the position have it, also the one that stops.
    const [, latitude, longitude, accuracy] = FIXES.at(-1)!;
    await moveTo(page, [0, latitude + 0.000002, longitude, accuracy]);
    await record.click();
    await expect(record).not.toBeChecked();
    await standAt(page, MARKET);
    await page.reload();
    await expect(record).not.toBeChecked();
    await standAt(page, MARKET);
    await page.clock.fastForward(60_000);
    expect(await saved(page)).toEqual(CELLS);
    expect(await discoveries(page)).toEqual([]);
  });

  await test.step("deleting asks first, and then all of it is gone", async () => {
    await visited(page).getByRole("button", { name: "Delete" }).click();
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText("You can't undo this.");
    await expectAccessible(page);
    await question.getByRole("button", { name: "Keep it" }).click();
    await expect(question).toBeHidden();
    expect(await saved(page)).toEqual(CELLS);
    await visited(page).getByRole("button", { name: "Delete" }).click();
    await question.getByRole("button", { name: "Delete it" }).click();
    await expect(visited(page).getByRole("status")).toHaveText(
      "Nothing discovered yet",
    );
    expect(await saved(page)).toEqual([]);
  });

  await test.step("switched on again, the market is discovered at last", async () => {
    await visited(page).getByRole("switch").click();
    await standAt(page, MARKET);
    await expect
      .poll(() => discoveries(page))
      .toEqual([`Discovered: ${MARKET.name}`]);
    await page.clock.fastForward(30_000);
    await expect.poll(() => saved(page)).toContain("18/186602/123783");
  });

  await test.step("on a fast road there is new ground all the time, and it is written every 30 seconds", async () => {
    // 35 m a second to the south. A cell is 300 m high, so one every 9 seconds.
    const road = Array.from({ length: 24 }, (_, i): Fix => [
      i * STEP,
      MARKET.latitude - (i * STEP * 35) / 111_195,
      MARKET.longitude,
      10,
    ]);
    for (const fix of road) await moveTo(page, fix);
    await page.clock.fastForward(30_000);
    await expect
      .poll(async () => (await saved(page)).length)
      .toBeGreaterThan(8);
    const writes = await page.evaluate(() => window.visitedSpy.writes);
    expect(writes.length).toBeGreaterThan(2);
    const apart = writes.slice(1).map((at, i) => at - writes[i]!);
    // A write takes a moment to get to the database, and on a slow machine a second.
    expect(Math.min(...apart)).toBeGreaterThanOrEqual(27_000);
  });

  const signOut = async (alsoDelete: boolean) => {
    await goTo(page, "/settings");
    await settings(page)
      .getByRole("button", { name: /^Sign out/ })
      .click();
    const question = page.getByRole("alertdialog");
    const also = question.getByRole("switch", {
      name: "Also delete where I've been",
    });
    await expect(also).not.toBeChecked();
    await expectAccessible(page);
    if (alsoDelete) await also.click();
    await question.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByLabel("Username")).toBeVisible();
    // Whoever holds the phone now does not see where I was.
    expect(
      await page.evaluate(
        (ids) => ids.filter((id) => window.blipMap.getLayer(id)),
        layers,
      ),
    ).toEqual([]);
  };

  await test.step("a sign-out keeps it, and hides it", async () => {
    const before = await saved(page);
    await signOut(false);
    expect(await saved(page)).toEqual(before);
    await signIn(page, info);
    await goTo(page, "/settings/visited");
    await expect(visited(page).getByRole("status")).toHaveText(
      /^\d\.\d km² discovered$/,
    );
  });

  await test.step("a sign-out deletes it when I say so", async () => {
    await signOut(true);
    expect(await saved(page)).toEqual([]);
  });

  await test.step("nothing that was sent or logged holds a cell or a position", async () => {
    const holding = (texts: string[]) =>
      texts.filter((text) => {
        const rest = text.replace(AREA_FILE, "");
        return COORDINATE.test(rest) || CELL.test(rest);
      });
    // The check itself finds them.
    expect(holding([CELLS[0]!, `[${latitude}]`, "10/728/483"])).toHaveLength(3);
    expect(
      sent.filter((text) => text.includes("/api/v1/")).length,
    ).toBeGreaterThan(10);
    expect(sent.some((text) => text.includes('"arrived"'))).toBe(true);
    expect(holding(sent)).toEqual([]);
    expect(holding(logged)).toEqual([]);
  });

  quiet();
});
