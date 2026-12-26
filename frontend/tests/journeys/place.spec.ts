import { expect, test } from "@playwright/test";

import { expectAccessible, signIn } from "../helpers/app";

test("a place from its first pin to undo", async ({ page }, info) => {
  const name = `Lighthouse ${Date.now()}`;
  const row = page.getByRole("link", { name });
  const sheet = page.getByRole("region", { name: "Places" });

  await signIn(page, info);
  // The map must live through every screen, so it is marked and found again.
  await page
    .getByRole("region", { name: "Map" })
    .evaluate((map) => map.setAttribute("data-first", ""));

  await test.step("create it at the centre of the map", async () => {
    await page.getByRole("link", { name: "Places" }).click();
    await expect(
      sheet.getByRole("heading", { name: "Places", exact: true }),
    ).toBeVisible();
    await expectAccessible(page);

    await page.getByRole("link", { name: "Add place" }).click();
    await page.getByRole("button", { name: "Save place" }).click();
    await expect(page.getByText("Give it a name.")).toBeVisible();
    await expect(page.getByText("Choose where it is.")).toBeVisible();
    await expect(page.getByLabel("Name", { exact: true })).toBeFocused();

    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Drop a pin" }).click();
    await expect(sheet).toBeHidden();
    await expectAccessible(page);
    await expect(page.getByText("The map didn't load.")).toBeHidden();
    await page.getByRole("button", { name: "Use this spot" }).click();
    await expect(page.getByText("The spot you picked")).toBeVisible();

    await page.getByRole("radio", { name: "Outdoors" }).click();
    await page.getByRole("button", { name: "Add hours" }).click();
    await page.getByLabel("Opens").fill("18:00");
    await page.getByLabel("Closes").fill("02:00");
    await expect(page.getByText("Closes the next day")).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: "Save place" }).click();

    await expect(page.getByText(`${name} saved`)).toBeVisible();
    await expect(page.getByRole("heading", { name })).toBeVisible();
    await expect(page.getByText("6:00 PM–2:00 AM the next day")).toBeVisible();
    await expectAccessible(page);
  });

  await test.step("edit it", async () => {
    await page.getByRole("link", { name: "Edit" }).click();
    await page.getByLabel("Also called").fill("the light, beacon");
    await page.getByRole("radio", { name: "200 m" }).click();
    await page.getByLabel("Notes").fill("Mind the steps.");
    await page.getByRole("button", { name: "Save place" }).click();
    await expect(page.getByText("the light, beacon")).toBeVisible();
    await expect(page.getByText("200 m")).toBeVisible();
  });

  await expect(page.getByRole("region", { name: "Map" })).toHaveAttribute(
    "data-first",
  );

  await test.step("find it again after the app was closed", async () => {
    await page.goto("/places");
    await row.click();
    await expect(page.getByText("the light, beacon")).toBeVisible();
    await expect(page.getByText("Mind the steps.")).toBeVisible();
  });

  await test.step("delete it, after a yes", async () => {
    const dialog = page.getByRole("alertdialog");
    await page.getByRole("button", { name: "Delete" }).click();
    await expect(dialog).toContainText(name);
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Keep it" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("heading", { name })).toBeVisible();

    await page.getByRole("button", { name: "Delete" }).click();
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText(`${name} deleted`)).toBeVisible();
    await expect(row).toBeHidden();
  });

  await test.step("undo", async () => {
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Undone", { exact: true })).toBeVisible();
    await expect(row).toBeVisible();
  });

  await test.step("leave nothing behind", async () => {
    await row.click();
    await page.getByRole("button", { name: "Delete" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete" })
      .click();
    await expect(row).toBeHidden();
  });
});
