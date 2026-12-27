import { expect, test } from "@playwright/test";

import {
  expectAccessible,
  markers,
  setSampleTime,
  settledMap,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

test("the map is the home screen, with the one objective", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);

  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
  const objective = page.locator(".obj-tag");
  await expect(objective.locator(".t")).toHaveText("Catch the ferry");
  await expect(objective.locator(".m b")).toHaveText("6:40 AM");
  await expect(objective.locator(".m span")).toHaveText(/\d[\d.,]* (m|km)$/);
  await expect(objective.locator(".m .arrow")).toBeVisible();
  await expectAccessible(page);
});

test("the app opens on the user and the next mission, both on the screen", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await settledMap(page);
  // Nobody tapped "Go to me": the permission was there already.
  const seen = await page.evaluate(() => {
    const inside = (element: Element | null | undefined) => {
      if (!element) return null;
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return (
        left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight
      );
    };
    const middle = document.querySelector(".me")?.getBoundingClientRect();
    return {
      me: inside(document.querySelector(".me")),
      meX: middle && (middle.left + middle.width / 2) / innerWidth,
      // The ferry is the only marker with a C.
      next: inside(
        [...document.querySelectorAll(".mk-wrap")].find(
          ({ textContent }) => textContent?.trim() === "C",
        ),
      ),
    };
  });
  expect(seen.me).toBe(true);
  expect(seen.meX).toBeCloseTo(0.5, 1);
  expect(seen.next).toBe(true);
});

test("the HUD fades after 6 s without a touch and returns at once", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await signIn(page, info);
  await expect(page.locator("body")).toHaveClass(/idle/, {
    timeout: 20_000,
  });
  await expect(page.locator(".objective")).toBeVisible();

  await page.keyboard.press("Shift");
  await expect(page.locator("body")).not.toHaveClass(/idle/);
});

test("a tap on a marker opens its card", async ({ page }, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);

  // The map may still be flying to the user. Wait until it has settled.
  await settledMap(page);
  // The first marker that is on screen, and not under the HUD.
  const index = await markers(page).evaluateAll((all) =>
    all.findIndex((marker) => {
      const box = marker.getBoundingClientRect();
      const x = box.left + box.width / 2;
      const y = box.top + box.height / 2;
      const hit = document.elementFromPoint(x, y);
      return (
        x >= 0 &&
        y >= 0 &&
        x <= innerWidth &&
        y <= innerHeight &&
        hit !== null &&
        marker.contains(hit)
      );
    }),
  );
  expect(index).toBeGreaterThanOrEqual(0);
  await markers(page).nth(index).click();
  await expect(page).toHaveURL(/\/missions\/[0-9a-f-]{36}/);
});

test("the screen never scrolls sideways at 320, 390 and 1440 px", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const overflow = await page.evaluate(
      () => document.body.scrollWidth - window.innerWidth,
    );
    expect(overflow, `at ${width} px`).toBeLessThanOrEqual(0);
  }
});

test("the home screen, as a picture in the test results", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
  await settledMap(page);
  await page.screenshot({
    path: info.outputPath("home.jpg"),
    type: "jpeg",
  });
});
