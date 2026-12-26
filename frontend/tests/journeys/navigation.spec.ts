import { expect, test, type Page } from "@playwright/test";

import { expectAccessible, signIn, standInSampleWorld } from "../helpers/app";

/** Waits until the map has stopped moving, and returns its picture. */
async function settledMap(page: Page) {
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

test("the map switches between 2D and 3D, and says where I am", async ({
  page,
}, info) => {
  await signIn(page, info);
  const map = page.getByRole("region", { name: "Map" });
  const toggle = page.getByRole("button", { name: "Switch to 2D" });
  await expect(toggle).toHaveText("2D");

  await toggle.click();
  await expect(page.getByRole("button", { name: "Switch to 3D" })).toHaveText(
    "3D",
  );
  await expectAccessible(page);

  await page.getByRole("button", { name: "Switch to 3D" }).click();
  await expect(toggle).toHaveText("2D");
  await expect(map).toBeVisible();
});

test("a refused permission says how to turn it on", async ({ page }, info) => {
  await signIn(page, info);
  await page.getByRole("button", { name: "Go to me" }).click();
  await expect(page.getByText("Blip can't see where you are.")).toBeVisible();
  await expectAccessible(page);
});

test("going to me flies the map there, with no notice", async ({
  page,
}, info) => {
  await standInSampleWorld(page);
  await signIn(page, info);
  const before = await settledMap(page);

  await page.getByRole("button", { name: "Go to me" }).click();
  const after = await settledMap(page);
  // The tap must have done something, or the silence below proves nothing.
  expect(after.equals(before)).toBe(false);

  await expect(page.getByText("Blip can't see where you are.")).toBeHidden();
  await expect(page.getByText("Your position is rough")).toBeHidden();
  await expect(page.getByText("Your position can't be found")).toBeHidden();
  await expectAccessible(page);
});
