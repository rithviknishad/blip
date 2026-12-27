import { expect, test, type Page } from "@playwright/test";

import {
  expectAccessible,
  setSampleTime,
  setServerDown,
  signIn,
} from "../helpers/app";
import { mockAlerts, withoutPushService } from "../helpers/push";

/** For the evidence: BLIP_SHOTS=<folder> npx playwright test alerts-page */
async function shot(page: Page, name: string) {
  const folder = process.env.BLIP_SHOTS;
  if (folder)
    await page.screenshot({
      path: `${folder}/4e-${name}-${test.info().project.name}.jpg`,
      quality: 80,
    });
}

/** The browser of the test as one of a user: what it allows, and where it runs. */
async function openAs(
  page: Page,
  device: { permission?: NotificationPermission; standalone?: boolean },
) {
  await withoutPushService(page, device.standalone);
  await page.addInitScript(({ permission, standalone }) => {
    if (permission) {
      Object.defineProperty(Notification, "permission", {
        get: () => permission,
      });
      Notification.requestPermission = () => Promise.resolve(permission);
    }
    if (standalone !== undefined)
      Object.defineProperty(navigator, "standalone", {
        get: () => standalone,
      });
  }, device);
  await setSampleTime(page, "2026-12-28T12:00");
  await signIn(page, test.info());
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.goto("/settings/alerts");
}

const sheetOf = (page: Page) => page.getByRole("region", { name: "Alerts" });
const switchOf = (page: Page) =>
  sheetOf(page).getByRole("switch", { name: "Alerts on this device" });

test("the settings of alerts are kept, and need a connection", async ({
  page,
}) => {
  await openAs(page, { permission: "granted", standalone: true });
  const sheet = sheetOf(page);

  await expect(switchOf(page)).toBeEnabled();
  await expectAccessible(page);
  await shot(page, "off");

  await switchOf(page).click();
  await expect(switchOf(page)).toBeChecked();
  await expect(sheet.getByRole("radio", { name: "15 min" })).toBeChecked();
  await expectAccessible(page);
  await shot(page, "on");
  for (const row of await page.locator("[data-row]").all())
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(48);

  await sheet.getByRole("button", { name: "Back" }).click();
  const row = page.getByRole("link", { name: "Alerts" });
  await expect(row).toContainText("On for this device");
  await expectAccessible(page); // it also waits until nothing moves
  await shot(page, "settings");
  await row.click();

  await sheet.getByRole("radio", { name: "30 min" }).click();
  await sheet.getByRole("combobox", { name: "Quiet hours From" }).click();
  await page.getByRole("option", { name: "11:30 PM" }).click();
  await expect
    .poll(async () => (await mockAlerts(page)).alertSettings)
    .toMatchObject({
      minutes_before: 30,
      quiet_from: "23:30",
      quiet_to: "07:00",
    });
  await page.reload();
  await expect(sheet.getByRole("radio", { name: "30 min" })).toBeChecked();
  await expect(
    sheet.getByRole("combobox", { name: "Quiet hours From" }),
  ).toContainText("11:30 PM");

  await setServerDown(page, true);
  await page.reload();
  await expect(
    sheet.getByText("Alerts need a connection to change."),
  ).toBeVisible();
  await expect(switchOf(page)).toBeChecked();
  await expect(switchOf(page)).toBeDisabled();
  await expect(
    sheet.getByRole("button", { name: "Send a test" }),
  ).toBeDisabled();
  await expectAccessible(page);
  await shot(page, "offline");
});

test("a permission that was refused says how to change it", async ({
  page,
}) => {
  await openAs(page, { permission: "denied", standalone: true });
  await expect(
    sheetOf(page).getByText(/^This browser blocks alerts from Blip\./),
  ).toBeVisible();
  await expect(switchOf(page)).toBeHidden();
  await expectAccessible(page);
  await shot(page, "denied");
});

test("on an iPhone, Blip has to be on the home screen first", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, "maxTouchPoints", {
      get: () => 5,
    });
  });
  await openAs(page, { standalone: false });
  await expect(
    sheetOf(page).getByText(/Tap Share, then "Add to Home Screen"/),
  ).toBeVisible();
  await expect(switchOf(page)).toBeHidden();
  await expectAccessible(page);
  await shot(page, "home-screen");
});
