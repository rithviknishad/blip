import { expect, test, type Page } from "@playwright/test";

import {
  expectAccessible,
  quietConsole,
  setSampleTime,
  signIn,
} from "../helpers/app";

/** From the map to the settings, the way a user goes. */
async function openSettings(page: Page) {
  // The board of a wide screen has the way to the settings itself.
  if ((page.viewportSize()?.width ?? 0) < 1024)
    await page.getByRole("link", { name: "All missions" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
}

/** For the evidence: BLIP_SHOTS=<folder> npx playwright test agents */
function shotsOf(page: Page, project: string) {
  const folder = process.env.BLIP_SHOTS;
  return async (name: string) => {
    if (folder)
      await page.screenshot({
        path: `${folder}/3l-${name}-${project}.jpg`,
        quality: 80,
      });
  };
}

test("a key for an agent: make it, see it once, end it", async ({
  page,
}, info) => {
  const expectQuiet = quietConsole(page);
  const sheet = page.getByRole("region", { name: "Agents" });
  const shot = shotsOf(page, info.project.name);

  await setSampleTime(page, "2026-12-28T12:00");
  await signIn(page, info);

  await test.step("the settings lead to the agents", async () => {
    await openSettings(page);
    await page.getByRole("link", { name: /^Agents/ }).click();
    await expect(page).toHaveURL(/\/settings\/agents$/);
    await expect(sheet.getByText("No agents yet")).toBeVisible();
    await expectAccessible(page);
    await shot("empty");
  });

  await test.step("a new agent needs a name", async () => {
    await sheet.getByRole("button", { name: "Add an agent" }).click();
    await sheet.getByRole("button", { name: "Make key" }).click();
    await expect(sheet.getByText("Give it a name.")).toBeVisible();
    await sheet.getByLabel("Name").fill("Laptop");
    await sheet.getByRole("switch", { name: "Read only" }).click();
    await expectAccessible(page);
    await shot("new");
    await sheet.getByRole("button", { name: "Make key" }).click();
  });

  const key = sheet.getByText("blip_mock1234_only-shown-once", { exact: true });

  await test.step("the key is shown with the line for the terminal", async () => {
    await expect(
      sheet.getByRole("heading", { name: "Key for Laptop" }),
    ).toBeVisible();
    await expect(key).toBeVisible();
    const { origin } = new URL(page.url());
    await expect(sheet).toContainText(
      ` mcp add --transport http blip ${origin}/mcp --header "Authorization: Bearer blip_mock1234_only-shown-once"`,
    );
    for (const name of ["Copy the key", "Copy the command", "Done"]) {
      const box = await sheet.getByRole("button", { name }).boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
    await expectAccessible(page);
    await shot("key");
  });

  await test.step("after that it is in no screen and in no storage", async () => {
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet.getByRole("listitem")).toContainText(
      "Never used, read only",
    );
    await expect(key).toBeHidden();
    await page.reload();
    await expect(sheet.getByRole("listitem")).toContainText("Laptop");
    await expect(key).toBeHidden();
    const kept = await page.evaluate(() =>
      JSON.stringify([{ ...localStorage }, { ...sessionStorage }]),
    );
    expect(kept).not.toContain("only-shown-once");
    await expectAccessible(page);
    await shot("list");
  });

  await test.step("ending it asks first", async () => {
    await sheet.getByRole("button", { name: "End Laptop" }).click();
    const question = page.getByRole("alertdialog");
    await expect(question).toContainText('End the key of "Laptop"?');
    await expectAccessible(page);
    await shot("end");
    await question.getByRole("button", { name: "Keep it" }).click();
    await expect(question).toBeHidden();
    await expect(sheet.getByRole("listitem")).toHaveCount(1);

    await sheet.getByRole("button", { name: "End Laptop" }).click();
    await question.getByRole("button", { name: "End key" }).click();
    await expect(sheet.getByText("No agents yet")).toBeVisible();
    await expect(
      page.getByText("The key of Laptop has ended", { exact: true }),
    ).toBeVisible();
  });

  await test.step("back leads to the settings", async () => {
    await sheet.getByRole("button", { name: "Back" }).click();
    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
  });

  expectQuiet();
});
