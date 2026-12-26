import { expect, test } from "@playwright/test";

import {
  markers,
  quietConsole,
  setSampleTime,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

const FERRY = "Catch the ferry";

test("offline: the map, the missions and the plain line stay, and writes wait", async ({
  page,
  context,
}, info) => {
  // With the network cut, the browser logs each request that fails. Nothing else is allowed.
  const quiet = quietConsole(page, [/Failed to load resource/]);
  // Directions open a map in a new tab. The test stays in the app.
  await page
    .context()
    .route("https://www.google.com/**", (route) => route.abort());
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
  // The app shell is kept by the service worker, so the page can open with no network.
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await context.setOffline(true);
  await page.reload();

  await test.step("reading works, and the plain line says what is next", async () => {
    await expect(page.locator(".obj-tag .t")).toHaveText(FERRY);
    await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
    await expect(page.locator("p.brief")).toHaveText(
      "Next: Catch the ferry, 6:40 AM",
    );
  });

  await test.step("the bar says why it is off, and nothing that writes is enabled", async () => {
    await expect(
      page.getByRole("status").filter({
        hasText: "Offline. Changes need a connection.",
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Tell me what to do" }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Talk to Blip" }),
    ).toBeDisabled();

    await page.locator(".obj-tag").click();
    await expect(page).toHaveURL(
      /\/missions\/20000000-0000-4000-8000-000000000001/,
    );
    const card = page.getByRole("region", { name: FERRY });
    await expect(card.getByRole("button", { name: /^Start/ })).toBeDisabled();
    await expect(card.getByRole("button", { name: /^Done/ })).toBeDisabled();
  });

  await test.step("the network returns, and writes work without a reload", async () => {
    await context.setOffline(false);
    await expect(
      page.getByText("Offline. Changes need a connection."),
    ).toBeHidden();
    const card = page.getByRole("region", { name: FERRY });
    await expect(card.getByRole("button", { name: /^Start/ })).toBeEnabled();
    await card.getByRole("button", { name: /^Start/ }).click();
    await expect(page.getByText(`${FERRY} started`)).toBeVisible();
    await expect(card.getByRole("status")).toHaveText(/^On the way/);
  });

  quiet();
});
