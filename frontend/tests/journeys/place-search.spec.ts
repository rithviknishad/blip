import { expect, test } from "@playwright/test";

import {
  expectAccessible,
  openPlaces,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

test("search for a public place, save it, and undo", async ({ page }, info) => {
  const sheet = page.getByRole("region", { name: "Places" });

  await signIn(page, info);

  await test.step("from the list to the search", async () => {
    await openPlaces(page);
    await page.getByRole("link", { name: "Search the map" }).click();
    await expect(
      sheet.getByRole("heading", { name: "Search the map", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Name of a place")).toBeFocused();
  });

  await test.step("one letter is not searched", async () => {
    await page.getByLabel("Name of a place").fill("g");
    await page.getByRole("button", { name: "Search the map" }).click();
    await expect(page.getByText("Type at least 2 letters.")).toBeVisible();
  });

  await test.step("search for gallery and see the results", async () => {
    await page.getByLabel("Name of a place").fill("gallery");
    await page.getByRole("button", { name: "Search the map" }).click();
    const result = page.getByRole("button", { name: /Harbour gallery/ });
    await expect(result).toBeVisible();
    await expect(
      sheet.getByText("© OpenStreetMap", { exact: true }),
    ).toBeVisible();
    await expectAccessible(page);
  });

  await test.step("save the result", async () => {
    await page.getByRole("button", { name: /Harbour gallery/ }).click();
    await expect(page.getByText("Harbour gallery saved")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Harbour gallery" }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/places\/[^/]+$/);
    await expectAccessible(page);
  });

  await test.step("undo takes the new place back", async () => {
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Undone", { exact: true })).toBeVisible();
  });

  await test.step("nothing found says so and offers a pin", async () => {
    await page.goto("/places/search");
    await page.getByLabel("Name of a place").fill("blue door shop");
    await page.getByRole("button", { name: "Search the map" }).click();
    await expect(
      page.getByText('Nothing found for "blue door shop". Drop a pin instead.'),
    ).toBeVisible();
    await expectAccessible(page);
  });
});

test("the places are in the order of their distance, once the phone knows where it is", async ({
  page,
}, info) => {
  await standInSampleWorld(page);
  await signIn(page, info);
  await openPlaces(page);
  const rows = page
    .getByRole("region", { name: "Places" })
    .getByRole("listitem");
  // By name the garden would come first: the market is 70 m nearer.
  await expect(rows.nth(0)).toContainText(/^Promenade night market.*680 m$/);
  await expect(rows.nth(1)).toContainText(/^Community garden.*750 m$/);
  await expect(rows.nth(2)).toContainText(/^Harbour ferry jetty.*1\.2 km$/);
});
