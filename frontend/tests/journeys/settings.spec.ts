import { expect, test } from "@playwright/test";

import { expectAccessible, setSampleTime, signIn } from "../helpers/app";

test("the look, the AI and signing out", async ({ page }, info) => {
  const sheet = page.getByRole("region", { name: "Settings" });
  const map = page.getByRole("region", { name: "Map", exact: true });
  const theme = () => page.locator("html").getAttribute("data-theme");

  // Noon on Monday in the sample world: the map is in its day look.
  await setSampleTime(page, "2026-12-28T12:00");
  await signIn(page, info);

  await test.step("open the sheet over the map", async () => {
    await page.goto("/settings");
    await expect(
      sheet.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    await expect(map).toBeVisible();
    await expect.poll(theme).toBe("day");
    await expectAccessible(page);
  });

  await test.step("every row is at least 48 px high", async () => {
    const rows = page.locator("[data-row]");
    for (const name of [
      "Look",
      "Open the map in 2D",
      "Map areas",
      "Unlock the map as I travel",
      "Where you've been",
      "Blip's AI",
      "Offer side missions",
      "Alerts",
      "Sound",
      "Agents",
      "Places",
      "Timezone",
      "Sign out",
    ])
      await expect(rows.filter({ hasText: name })).not.toHaveCount(0);
    for (const row of await rows.all()) {
      const box = await row.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
    }
  });

  await test.step("the look changes the map at once, and is kept", async () => {
    await page.getByRole("radio", { name: "Night" }).click();
    await expect.poll(theme).toBe("night");
    await page.reload();
    await expect(sheet).toBeVisible();
    await expect(map).toBeVisible();
    await expect(page.getByRole("radio", { name: "Night" })).toBeChecked();
    await expect.poll(theme).toBe("night");
    await page.getByRole("radio", { name: "Auto" }).click();
    await expect.poll(theme).toBe("day");
  });

  await test.step("AI off says only Off, and stays off after a reload", async () => {
    const ai = page.getByRole("switch", { name: "Use AI" });
    await expect(ai).toBeChecked();
    await expect(page.getByText(/^Ready, /)).toBeVisible();
    await ai.click();
    await expect(page.getByText("Off", { exact: true })).toBeVisible();
    await page.reload();
    await expect(sheet).toBeVisible();
    await expect(map).toBeVisible();
    await expect(
      page.getByRole("switch", { name: "Use AI" }),
    ).not.toBeChecked();
    await expect(page.getByText("Off", { exact: true })).toBeVisible();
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
