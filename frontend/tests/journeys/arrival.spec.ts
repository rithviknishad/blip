import { expect, test, type Page, type TestInfo } from "@playwright/test";

import walk from "../fixtures/tracks/walk.json" with { type: "json" };
import {
  expectAccessible,
  markers,
  quietConsole,
  signIn,
} from "../helpers/app";

const GALLERY_ID = "20000000-0000-4000-8000-000000000007";
const GALLERY = "See the new gallery";
const AT_GALLERY = "You're at Harbour gallery. Done with it?";
const AT_VIEWPOINT = "You're at Fishing nets viewpoint. Done with it?";
/** Any latitude or longitude of the sample world. */
const COORDINATE = /\b(9\.9[5-9]\d|76\.2[3-9]\d)/;
/** Seconds between two positions of the track that are played. */
const STEP = 3;
/** Second, latitude, longitude, accuracy. */
type Fix = [number, number, number, number];

interface Spy {
  /** The newest position of each watch of the page. */
  seen: Map<number, string>;
  notices: string[];
  requests: string[];
}
type SpiedWindow = typeof window & { spy: Spy };

/**
 * Before the page runs: the browser stamps a position with the real time, but
 * the page lives on the clock of the sample world, so its time is put there.
 * And every notice is noted down, because a wrong one could come and go.
 */
async function spyOnPage(page: Page) {
  await page.addInitScript(() => {
    const spy: Spy = { seen: new Map(), notices: [], requests: [] };
    (window as SpiedWindow).spy = spy;
    const { watchPosition } = Geolocation.prototype;
    let watches = 0;
    Geolocation.prototype.watchPosition = function (found, ...rest) {
      const watch = watches++;
      const restamped = ({ coords }: GeolocationPosition) => {
        spy.seen.set(watch, `${coords.latitude},${coords.longitude}`);
        found({ coords, timestamp: Date.now() } as GeolocationPosition);
      };
      return watchPosition.call(this, restamped, ...rest);
    };
    new MutationObserver((records) => {
      for (const { addedNodes } of records)
        for (const node of addedNodes)
          if (node instanceof Element)
            for (const title of node.querySelectorAll("[data-title]"))
              // New ground on the way has a notice too: see visited.spec.ts.
              if (!title.textContent?.startsWith("Discovered: "))
                spy.notices.push(title.textContent ?? "");
    }).observe(document, { childList: true, subtree: true });
  });
}

/** The API answers inside the page, so its requests are noted there. */
async function spyOnRequests(page: Page) {
  await page.evaluate(() => {
    const { fetch, spy } = window as SpiedWindow;
    window.fetch = async (input, init) => {
      const request = new Request(input, init);
      spy.requests.push(
        [
          request.method,
          request.url,
          JSON.stringify([...request.headers]),
          await request.clone().text(),
        ].join(" "),
      );
      return fetch(input, init);
    };
  });
}

const spied = (page: Page, what: "notices" | "requests") =>
  page.evaluate((key) => (window as SpiedWindow).spy[key], what);

const notice = (page: Page, text: string) =>
  page.locator("[data-sonner-toast]", { hasText: text });

/**
 * Walks on until `there`, or to the end. Says whether it got there. Every third
 * position is enough, and saves time.
 */
async function walkOn(
  page: Page,
  steps: Iterator<number[]>,
  there: (second: number) => Promise<boolean> | boolean,
) {
  for (let next = steps.next(); !next.done; next = steps.next()) {
    const [second, latitude, longitude, accuracy] = next.value as Fix;
    await page.context().setGeolocation({ latitude, longitude, accuracy });
    await page.waitForFunction((here) => {
      const { seen } = (window as SpiedWindow).spy;
      return [...seen.values()].every((spot) => spot === here);
    }, `${latitude},${longitude}`);
    await page.clock.fastForward(STEP * 1000);
    if (await there(second)) return true;
  }
  return false;
}

test("a walk past three places: two arrivals, and Done", async ({
  page,
}, info: TestInfo) => {
  test.setTimeout(120_000);
  const quiet = quietConsole(page);
  // Directions open a map in a new tab. The test stays in the app.
  await page
    .context()
    .route("https://www.google.com/**", (route) => route.abort());
  const sent: string[] = [];
  page.on("request", (request) =>
    sent.push(`${request.url()} ${request.postData() ?? ""}`),
  );
  const logged: string[] = [];
  page.on("console", (message) => logged.push(message.text()));

  const fixes = walk.fixes as Fix[];
  const steps = fixes.filter(([second]) => second % STEP === 0).values();
  const [, latitude, longitude, accuracy] = fixes[0]!;
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude, longitude, accuracy });
  await page.clock.install({ time: new Date(walk.starts_at) });
  await spyOnPage(page);
  await signIn(page, info);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
  await spyOnRequests(page);
  const card = page.getByRole("region", { name: GALLERY });

  await test.step("I start the gallery", async () => {
    await page.evaluate(
      (to) => window.history.pushState(null, "", to),
      `/missions/${GALLERY_ID}`,
    );
    await card.getByRole("button", { name: "Start" }).click();
    await expect(card.getByRole("status")).toHaveText("On the way");
    await expect(notice(page, `${GALLERY} started`)).toBeVisible();
    await card.getByRole("link", { name: "Close" }).click();
    await expect(card).toBeHidden();
  });

  await test.step("beside the post office nothing is said, and the controls fade", async () => {
    // For half a minute the position was rough, and right on it.
    expect(await walkOn(page, steps, (second) => second >= 132)).toBe(true);
    expect(await spied(page, "notices")).toEqual([`${GALLERY} started`]);
    await expect(page.locator("body")).toHaveClass(/idle/);
  });

  await test.step("at the gallery its card opens, with the controls, and no notice says it again", async () => {
    expect(await walkOn(page, steps, () => card.isVisible())).toBe(true);
    await expect(page.locator("body")).not.toHaveClass(/idle/);
    await expect(card).toContainText("you're here");
    await expect(notice(page, AT_GALLERY)).toHaveCount(0);
  });

  await test.step("Done completes it", async () => {
    await card.getByRole("button", { name: "Done" }).click();
    await expect(page.locator(".banner")).toContainText(GALLERY);
    await expect(card.getByRole("status")).toHaveText("Done");
    await card.getByRole("link", { name: "Close" }).click();
  });

  await test.step("a jump and a tunnel later, the viewpoint has a notice and no card", async () => {
    // A phone has no pointer. This one would rest on the notice, whose time then stops.
    await page.mouse.move(0, 0);
    const there = () => notice(page, AT_VIEWPOINT).isVisible();
    expect(await walkOn(page, steps, there)).toBe(true);
    expect(new URL(page.url()).pathname).toBe("/");
    await expectAccessible(page);
  });

  await test.step("it goes away by itself, and nothing else comes", async () => {
    await walkOn(page, steps, () => false);
    await expect(notice(page, AT_VIEWPOINT)).toHaveCount(0);
    expect(await spied(page, "notices")).toEqual([
      `${GALLERY} started`,
      `${GALLERY} done`,
      AT_VIEWPOINT,
    ]);
  });

  await test.step("each arrival is sent once, and no request holds a coordinate", async () => {
    const requests = await spied(page, "requests");
    // This clock runs fast, so a request can run out of time here and be sent
    // again. It then has the same command ID, and the server does nothing twice.
    const byCommand = new Map(
      requests
        .filter((text) => text.includes('"arrived"'))
        .map((text) => [/"blip-command-id","([^"]+)"/.exec(text)?.[1], text]),
    );
    expect([...byCommand.keys()]).not.toContain(undefined);
    const arrivals = [...byCommand.values()];
    expect(arrivals).toHaveLength(2);
    for (const text of arrivals)
      expect(text).toContain('["blip-source","gps"]');
    expect(arrivals[0]).toContain(GALLERY_ID);

    expect(sent.length).toBeGreaterThan(0);
    const holding = (texts: string[]) =>
      texts.filter((text) => COORDINATE.test(text));
    expect(holding([...requests, ...sent, ...logged])).toEqual([]);
    // The saved places have coordinates of their own, with five decimals.
    const kept = await page.evaluate(() =>
      JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
    );
    expect(holding([kept])).toHaveLength(1);
    expect(fixes.filter((fix) => kept.includes(fix[2].toFixed(6)))).toEqual([]);
  });

  quiet();
});
