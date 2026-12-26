import { expect, test } from "@playwright/test";

import { expectAccessible, signIn } from "../helpers/app";

test("the look, the AI and signing out", async ({ page }, info) => {
  const sheet = page.getByRole("region", { name: "Settings" });
  const theme = () => page.locator("html").getAttribute("data-theme");

  await signIn(page, info);

  await test.step("open the sheet over the map", async () => {
    await page.goto("/settings");
    await expect(
      sheet.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Map", exact: true }),
    ).toBeVisible();
    await expectAccessible(page);
  });

  await test.step("every row is at least 48 px high", async () => {
    for (const row of [
      page.getByRole("link", { name: "Places" }),
      page.getByRole("button", { name: /^Sign out/ }),
      page.getByRole("radio", { name: "Night" }),
    ]) {
      const box = await row.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
    }
  });

  await test.step("the look changes the map at once, and is kept", async () => {
    await page.getByRole("radio", { name: "Night" }).click();
    await expect.poll(theme).toBe("night");
    await page.reload();
    await expect(sheet).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Map", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("radio", { name: "Night" })).toBeChecked();
    await expect.poll(theme).toBe("night");
    await page.getByRole("radio", { name: "Follow the time" }).click();
  });

  await test.step("AI off says so, and stays off after a reload", async () => {
    const ai = page.getByRole("switch", { name: "Use AI" });
    await expect(ai).toBeChecked();
    await expect(page.getByText(/^Ready, /)).toBeVisible();
    await ai.click();
    await expect(page.getByText(/^Off, /)).toBeVisible();
    await page.reload();
    await expect(sheet).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Map", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("switch", { name: "Use AI" }),
    ).not.toBeChecked();
    await expect(page.getByText(/^Off, /)).toBeVisible();
    // Axe must not read the page while the map is still being drawn.
    await expect(page.locator("#map canvas")).toBeAttached();
    await expectAccessible(page);
    await page.getByRole("switch", { name: "Use AI" }).click();
    await expect(page.getByText(/^Ready, /)).toBeVisible();
  });

  await test.step("sign out asks first", async () => {
    await page.getByRole("button", { name: /^Sign out/ }).click();
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText("This signs you out everywhere.");
    await expectAccessible(page);
    await question.getByRole("button", { name: "Cancel" }).click();
    await expect(question).toBeHidden();
    await expect(sheet).toBeVisible();
  });

  await test.step("sign out after the yes arrives at sign-in", async () => {
    await page.getByRole("button", { name: /^Sign out/ }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Sign out" })
      .click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByLabel("Username")).toBeVisible();
    await expectAccessible(page);
  });
});
