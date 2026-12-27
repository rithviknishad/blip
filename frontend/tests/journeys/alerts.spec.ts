import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import contract from "../../../docs/contracts/alert-message.json" with { type: "json" };
import {
  expectAccessible,
  quietConsole,
  setSampleTime,
  signIn,
} from "../helpers/app";
import { mockAlerts, withoutPushService } from "../helpers/push";

// Only Chromium lets a test hand a message to the service worker, as its push
// service would. On the size of a phone and of a desktop. What Safari's engine shows
// is in alerts-page.spec.ts.
test.use({ browserName: "chromium", channel: "chromium" });

const FERRY = "20000000-0000-4000-8000-000000000001";
const [STARTS, TEST] = ["starts", "test"].map((kind) =>
  contract.cases.find(({ message }) => message.kind === kind),
);

/** What the push service of the browser does when a message of the server comes. */
async function deliver(page: Page, message: object) {
  const session = await page.context().newCDPSession(page);
  const found = new Promise<string>((resolve) =>
    session.on(
      "ServiceWorker.workerRegistrationUpdated",
      ({ registrations }) =>
        registrations[0] && resolve(registrations[0].registrationId),
    ),
  );
  await session.send("ServiceWorker.enable");
  await session.send("ServiceWorker.deliverPushMessage", {
    origin: new URL(page.url()).origin,
    registrationId: await found,
    data: JSON.stringify(message),
  });
  await session.detach();
}

type Shown = { title: string; body?: string; data: unknown };
type Worker = ServiceWorkerGlobalScope & { shown: Shown[] };

/**
 * Notes what the service worker shows, once the browser has taken it. The list of
 * the system itself is shared by all browsers on a Mac, and one clears the other's.
 */
async function watchNotifications(context: BrowserContext) {
  const [worker] = context.serviceWorkers();
  await worker!.evaluate(() => {
    const scope = self as unknown as Worker;
    const { registration } = scope;
    const show = registration.showNotification.bind(registration);
    scope.shown = [];
    registration.showNotification = async (title, options) => {
      await show(title, options);
      scope.shown.push({ title, body: options?.body, data: options?.data });
    };
  });
  return {
    last: () =>
      worker!.evaluate(() => {
        const { title, body } = (self as unknown as Worker).shown.at(-1) ?? {};
        return { title, body };
      }),
    /** A tap on the last one, or on its button. The system draws both. */
    tap: (action = "") =>
      worker!.evaluate((action) => {
        const scope = self as unknown as Worker;
        const notification = { ...scope.shown.at(-1), close() {} };
        const event = new ExtendableEvent("notificationclick");
        scope.dispatchEvent(Object.assign(event, { notification, action }));
      }, action),
  };
}

test("switch on, send a test, tap it, and the mission opens", async ({
  page,
  context,
}) => {
  const quiet = quietConsole(page);
  const sheet = page.getByRole("region", { name: "Alerts" });
  const device = sheet.getByRole("switch", { name: "Alerts on this device" });
  await context.grantPermissions(["notifications"]);
  await withoutPushService(page);
  await setSampleTime(page);
  await signIn(page, test.info());
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);

  await test.step("without alerts, no plan leaves the app", async () => {
    await page.goto("/settings");
    const row = page.getByRole("link", { name: "Alerts" });
    await expect(row).toContainText("Off");
    await row.click();
    await expect(device).not.toBeChecked();
    expect((await mockAlerts(page)).alertPlan).toEqual([]);
  });

  await test.step("the switch tells the server about this browser", async () => {
    await device.click();
    await expect(device).toBeChecked();
    await expect(sheet.getByText("Quiet hours")).toBeVisible();
    expect((await mockAlerts(page)).subscriptions).toHaveLength(1);
    await expect
      .poll(async () => (await mockAlerts(page)).alertPlan[0])
      .toMatchObject({ mission_id: FERRY, at: "2026-12-28T00:55:00.000Z" });
    await expectAccessible(page);
  });

  const notifications = await watchNotifications(context);
  await test.step("a test arrives", async () => {
    await sheet.getByRole("button", { name: "Send a test" }).click();
    await expect(page.getByText("On its way.")).toBeVisible();
    expect((await mockAlerts(page)).alertTests).toEqual([FERRY]);
    await deliver(page, TEST!.message);
    await expect
      .poll(notifications.last)
      .toEqual({ title: "Catch the ferry", body: TEST!.line });
  });

  await test.step("a tap opens the mission", async () => {
    await notifications.tap();
    await expect(page).toHaveURL(`/missions/${FERRY}`);
    await expect(
      page.getByRole("region", { name: "Catch the ferry" }),
    ).toBeVisible();
  });

  await test.step("Done finishes it through the commands, with an Undo", async () => {
    await deliver(page, STARTS!.message);
    await expect
      .poll(notifications.last)
      .toEqual({ title: "Catch the ferry", body: "Starts at 6:40 AM" });
    await notifications.tap("done");
    await expect(page).toHaveURL("/");
    await expect(page.locator(".banner")).toContainText("Catch the ferry");
    const events = () =>
      page.evaluate(() =>
        (
          JSON.parse(sessionStorage.getItem("blip.mock.state") ?? "{}") as {
            events: { event: { verb: string; occurrence_date: string } }[];
          }
        ).events.map(({ event }) => `${event.verb} ${event.occurrence_date}`),
      );
    expect(await events()).toEqual(["completed 2026-12-28"]);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.poll(events).toHaveLength(2);
  });

  await test.step("the switch stays on, and ends it", async () => {
    await page.goto("/settings/alerts");
    await expect(device).toBeChecked();
    expect((await mockAlerts(page)).subscriptions).toHaveLength(1);
    await device.click();
    await expect(device).not.toBeChecked();
    await expect(sheet.getByText("Quiet hours")).toBeHidden();
    expect((await mockAlerts(page)).subscriptions).toEqual([]);
  });

  quiet();
});
