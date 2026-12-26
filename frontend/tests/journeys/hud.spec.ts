import { expect, test, type Page } from "@playwright/test";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  expectAccessible,
  setSampleTime,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

/** Where the screenshots of this packet are kept. */
const SHOTS = fileURLToPath(
  new URL("../../../docs/evidence/phase-1/img/", import.meta.url),
);

/** The map's markers. Their icons have no name, so they are found by class. */
const markers = (page: Page) => page.locator(".mk-wrap");

test("the map is the home screen, with the one objective and the legend", async ({
  page,
}, info) => {
  // The legend is on phones. On wide screens it is on the board (1L).
  test.skip(info.project.name === "desktop", "the legend is on phones only");
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);

  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
  const objective = page.locator(".obj-tag");
  await expect(objective.locator(".t")).toHaveText("Catch the ferry");
  await expect(objective.locator(".m")).toContainText("6:40 AM");
  await expect(objective.locator(".m b")).toHaveText(/\d[\d.,]* (m|km)$/);
  await expect(objective.locator(".arrow")).toBeVisible();

  const legend = page.getByRole("button", { name: /^Chores, \d+ left$/ });
  await expect(legend).toHaveAttribute("aria-pressed", "true");
  await expectAccessible(page);
});

test("hiding chores removes their markers, and showing them brings them back", async ({
  page,
}, info) => {
  test.skip(info.project.name === "desktop", "the legend is on phones only");
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
  const before = await markers(page).count();

  const chores = page.getByRole("button", { name: /^Chores, \d+ left$/ });
  await chores.click();
  await expect(chores).toHaveAttribute("aria-pressed", "false");
  await expect.poll(() => markers(page).count()).toBeLessThan(before);

  await chores.click();
  await expect(chores).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => markers(page).count()).toBe(before);
});

test("a tap on a marker opens its card", async ({ page }, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);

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

// Needs a mission that is started, and starting one is on the card (1G), which
// is not built yet. Once it is, this test is the way in.
test.fixme("under way: the position, the waypoint line and the edge arrow are there, also after a theme change", async ({
  page,
}, info) => {
  await setSampleTime(page, "2026-12-28T06:50");
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect(page.locator(".edge")).toBeVisible();
  await expect(page.locator(".edge")).toHaveAttribute(
    "aria-label",
    /Catch the ferry, /,
  );
  await page.evaluate(() =>
    localStorage.setItem("blip.map-theme", JSON.stringify("night")),
  );
  await page.reload();
  await expect(page.locator(".edge")).toBeVisible();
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

test("the three map themes, and the wide screen, as screenshots", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);

  if (info.project.name === "desktop") {
    await page.screenshot({
      path: join(SHOTS, "1p-desktop-1440.jpg"),
      type: "jpeg",
    });
    return;
  }
  for (const theme of ["day", "sunset", "night"]) {
    await page.evaluate(
      (value) => localStorage.setItem("blip.map-theme", JSON.stringify(value)),
      theme,
    );
    await page.reload();
    await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
    await page.screenshot({
      path: join(SHOTS, `1p-iphone-390-${theme}.jpg`),
      type: "jpeg",
    });
  }
});
