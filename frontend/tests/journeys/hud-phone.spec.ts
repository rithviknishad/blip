import { expect, test } from "@playwright/test";

import {
  markers,
  setSampleTime,
  settledMap,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

/** Legend and phone-only parts. Wide screens have the board (1L) instead. */
test("hiding chores removes their markers, and showing them brings them back", async ({
  page,
}, info) => {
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

test("the legend counts what is left, with one key for each kind", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await signIn(page, info);
  for (const [key, name] of [
    ["1", /^Main, \d+ left$/],
    ["2", /^Chores, \d+ left$/],
    ["3", /^Explore, \d+ left$/],
  ] as const) {
    await expect(
      page.locator(`button[data-key="${key}"]`),
    ).toHaveAccessibleName(name);
  }
});

/** The three map themes, each as a picture of the settled map. */
for (const theme of ["day", "sunset", "night"]) {
  test(`the ${theme} map shows the missions, with a picture in the test results`, async ({
    page,
  }, info) => {
    await setSampleTime(page);
    await standInSampleWorld(page);
    await signIn(page, info);
    await page.evaluate(
      (value) => localStorage.setItem("blip.map-theme", JSON.stringify(value)),
      theme,
    );
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
    await settledMap(page);
    await page.screenshot({
      path: info.outputPath(`home-${theme}.jpg`),
      type: "jpeg",
    });
  });
}
