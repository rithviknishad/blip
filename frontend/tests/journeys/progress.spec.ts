import { expect, test, type Page } from "@playwright/test";

import { expectAccessible, setSampleTime, signIn } from "../helpers/app";

const FERRY = "Catch the ferry";
const FERRY_URL = "/missions/20000000-0000-4000-8000-000000000001";
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;

/** The line above the missions: in the sheet of a phone, or on the board. */
const line = (page: Page) => page.getByRole("button", { name: /^Level \d/ });

async function openList(page: Page) {
  if (isPhone(page))
    await page.getByRole("link", { name: "All missions" }).click();
  await expect(line(page)).toBeVisible();
}

async function finishFerry(page: Page) {
  await page.getByRole("link", { name: `${FERRY} Starts 6:40 AM` }).click();
  const ferry = page.getByRole("region", { name: FERRY });
  await ferry.getByRole("button", { name: /^Done/ }).click();
  await expect(ferry.getByRole("status")).toHaveText("Done");
  await ferry.getByRole("link", { name: "Close" }).click();
}

const undo = (page: Page) =>
  page.locator("[data-sonner-toast]").getByRole("button", { name: "Undo" });

test("finishing the ferry adds points, and undo takes them away", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await signIn(page, info);
  await openList(page);
  await expect(line(page)).toHaveAccessibleName(/^Level 1 0 of 100 points$/);

  await finishFerry(page);
  await openList(page);
  await expect(line(page)).toHaveAccessibleName(
    "Level 1 30 of 100 points 1-day streak",
  );

  await test.step("a tap says more", async () => {
    await line(page).click();
    const sheet = page.getByRole("dialog", { name: "Level 1" });
    await expect(sheet).toContainText("70 points to level 2");
    await expect(sheet.getByRole("definition").first()).toHaveText(
      /Main 1\s*Chores 0\s*Explore 0/,
    );
    await expect(sheet.getByRole("definition").nth(1)).toHaveText("1 day");
    await expect(sheet.getByRole("definition").nth(2)).toHaveText("1 day");
    await expectAccessible(page);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    // The list behind it stays.
    await expect(line(page)).toBeVisible();
    await expectAccessible(page);
  });

  await undo(page).click();
  await expect(line(page)).toHaveAccessibleName(/^Level 1 0 of 100 points$/);
});

test("points count without a connection, and stay when the mission is deleted", async ({
  page,
  context,
}, info) => {
  await setSampleTime(page);
  await signIn(page, info);
  await openList(page);
  await page.waitForFunction(
    () =>
      navigator.serviceWorker.controller !== null &&
      localStorage.getItem("blip.queries")?.includes('"completions"'),
  );
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("Offline.")).toBeVisible();
  await openList(page);
  await finishFerry(page);
  await page.reload();
  await openList(page);
  await expect(line(page)).toHaveAccessibleName(/30 of 100 points/);

  await context.setOffline(false);
  await expect(page.getByText("Offline.")).toBeHidden();
  await page.goto(FERRY_URL);
  await page.getByRole("button", { name: "Delete" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByText(`${FERRY} deleted`)).toBeVisible();
  // Nothing on the device remembers what the ferry was.
  await page.evaluate(() => localStorage.removeItem("blip.queries"));
  await page.reload();
  await openList(page);
  await expect(line(page)).toHaveAccessibleName(/30 of 100 points/);
});
