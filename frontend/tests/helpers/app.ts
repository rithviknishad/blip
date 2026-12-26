import AxeBuilder from "@axe-core/playwright";
import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";

import sampleWorld from "../../../docs/contracts/sample-world.json" with { type: "json" };

/** The mock server takes any name and password. */
export function credentials({ project }: TestInfo) {
  if (project.name !== "real") return { username: "player", password: "mock" };
  const username = process.env.BLIP_E2E_USERNAME;
  const password = process.env.BLIP_E2E_PASSWORD;
  if (!username || !password)
    throw new Error("Set BLIP_E2E_USERNAME and BLIP_E2E_PASSWORD.");
  return { username, password };
}

export async function signIn(page: Page, info: TestInfo) {
  const { username, password } = credentials(info);
  await page.goto("/");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeHidden();
  await expect(page.getByRole("heading", { name: "Blip" })).toBeAttached();
}

/**
 * From the map to the place book, without a reload. A phone takes the way of
 * the user: missions, settings, places. A wide screen has no button for the
 * settings until the board (1L) is there, so it changes the address.
 */
export async function openPlaces(page: Page) {
  const missions = page.getByRole("link", { name: "Missions", exact: true });
  if (await missions.isVisible()) {
    await missions.click();
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("link", { name: "Places", exact: true }).click();
  } else {
    await page.evaluate(() => window.history.pushState(null, "", "/places"));
  }
}

/**
 * Stops the clock at a local time of the sample world. At 6:20 on Monday the
 * ferry leaves in 20 minutes. Call it before the first `goto`.
 */
export async function setSampleTime(page: Page, local = "2026-12-28T06:20") {
  await page.clock.setFixedTime(new Date(`${local}:00+05:30`));
}

/** Puts the device where the sample world's user stands, with permission. */
export async function standInSampleWorld(page: Page) {
  const { latitude, longitude } = sampleWorld.position;
  await page.context().grantPermissions(["geolocation"]);
  await page.context().setGeolocation({ latitude, longitude, accuracy: 12 });
}

/** Acts as if the private network is off. Only for the mock server. */
export async function setServerDown(page: Page, down: boolean) {
  await page.evaluate(
    (value) => sessionStorage.setItem("blip.mock.down", value),
    down ? "1" : "",
  );
}

/** No known accessibility problem, and nothing wider than the screen. */
export async function expectAccessible(page: Page) {
  // Colours are measured wrongly while something fades. A part that was only
  // just added starts to fade a moment later, so the page must stay still for
  // ten frames.
  await page.evaluate(async () => {
    for (let still = 0; still < 10; still++) {
      const moving = document
        .getAnimations()
        .filter(
          ({ effect, playState }) =>
            playState === "running" &&
            effect?.getComputedTiming().iterations !== Infinity,
        );
      if (moving.length) still = 0;
      await Promise.all(
        moving.map(({ finished }) => finished.catch(() => undefined)),
      );
      await new Promise(requestAnimationFrame);
    }
  });
  const { violations } = await new AxeBuilder({ page })
    // Base UI's invisible focus traps. In Safari they are nameless buttons on
    // purpose, or VoiceOver would walk out of an open dialog. They pass the
    // focus on at once, so nobody ever hears them.
    .exclude("[data-base-ui-focus-guard]")
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({
      id,
      nodes: nodes.map(({ html, failureSummary }) => [html, failureSummary]),
    })),
  ).toEqual([]);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/** The map's markers, which have no name, so they are found by class. */
export const markers = (page: Page): Locator => page.locator(".mk-wrap");

/** Waits until the map has stopped changing, and returns its picture. */
export async function settledMap(page: Page) {
  const map = page.getByRole("region", { name: "Map" });
  let previous = await map.screenshot();
  await expect
    .poll(
      async () => {
        const next = await map.screenshot();
        const same = next.equals(previous);
        previous = next;
        return same;
      },
      { intervals: [300], timeout: 15_000 },
    )
    .toBe(true);
  return previous;
}
