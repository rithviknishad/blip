import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  expectAccessible,
  markers,
  setSampleTime,
  settledMap,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

/** Where the screenshots of this packet are kept. */
const SHOTS = fileURLToPath(
  new URL("../../../docs/evidence/phase-1/img/", import.meta.url),
);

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

test("the HUD fades after 6 s without a touch and returns at once", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await signIn(page, info);
  await expect(page.locator("body")).toHaveClass(/idle/, { timeout: 8000 });
  await expect(page.locator(".objective")).toBeVisible();

  await page.keyboard.press("Shift");
  await expect(page.locator("body")).not.toHaveClass(/idle/);
});

test("a tap on a marker opens its card", async ({ page }, info) => {
  // No position here: with one, the map flies to the user, and the sample
  // places are too far away to be on screen.
  await setSampleTime(page);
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

test("the wide screen, as a screenshot once the map has settled", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
  await settledMap(page);
  await page.screenshot({
    path: join(SHOTS, "1p-desktop-1440.jpg"),
    type: "jpeg",
  });
});
