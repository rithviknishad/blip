import type { Page } from "@playwright/test";

/**
 * Subscribing asks the push service of the browser's maker, and no test may talk to
 * it. This stands in for that one step. The keys are the example of RFC 8291.
 *
 * Safari's engine has nothing of all this with the settings of an iPhone, as in a tab
 * there. For an app on the home screen, `installed` adds what such an app has.
 */
export async function withoutPushService(page: Page, installed = false) {
  await page.addInitScript((installed) => {
    if (installed && !("PushManager" in window)) {
      class PushManager {}
      class Notification {}
      Object.assign(window, { PushManager, Notification });
      Object.defineProperty(
        ServiceWorkerRegistration.prototype,
        "pushManager",
        {
          value: new PushManager(),
        },
      );
    }
    if (!("PushManager" in window)) return;
    const KEY = "test.push";
    const keys = {
      p256dh:
        "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
      auth: "BTBZMqHH6r4Tts7J_aSIgg",
    };
    const subscription = (options?: PushSubscriptionOptionsInit) => ({
      endpoint: "https://push.example/one",
      options: {
        applicationServerKey: (options?.applicationServerKey as Uint8Array)
          ?.buffer,
      },
      toJSON: () => ({
        endpoint: "https://push.example/one",
        expirationTime: null,
        keys,
      }),
      unsubscribe: () => {
        localStorage.removeItem(KEY);
        return Promise.resolve(true);
      },
    });
    Object.assign(PushManager.prototype, {
      subscribe(options: PushSubscriptionOptionsInit) {
        // As a browser does: only when the user can see every message.
        if (!options.userVisibleOnly) throw new Error("userVisibleOnly");
        localStorage.setItem(KEY, "1");
        return Promise.resolve(subscription(options));
      },
      getSubscription: () =>
        Promise.resolve(localStorage.getItem(KEY) ? subscription() : null),
    });
  }, installed);
}

/** What the mock server of this tab has about alerts. */
export const mockAlerts = (page: Page) =>
  page.evaluate(() => {
    const { alertPlan, alertSettings, alertTests, subscriptions } = JSON.parse(
      sessionStorage.getItem("blip.mock.state") ?? "{}",
    ) as {
      alertPlan: { mission_id: string; at: string; kind: string }[];
      alertSettings: Record<string, unknown>;
      alertTests: (string | null)[];
      subscriptions: { endpoint: string }[];
    };
    return { alertPlan, alertSettings, alertTests, subscriptions };
  });
