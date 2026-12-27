import { alertDevice, switchOff, switchOn } from "@/alerts/device";
import { db, server } from "@/mocks/server";
import { createQueryClient } from "@/Utils/request/queryClient";
import { startSession } from "@/Utils/request/session";
import { QueryObserver, type QueryClient } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** The parts of a browser that push needs. jsdom has none of them. */
class FakeBrowser {
  permission: NotificationPermission = "default";
  /** What the user says when asked. */
  answer: NotificationPermission = "granted";
  subscriptions = 0;
  subscription: PushSubscription | null = null;

  subscribe = async ({ applicationServerKey }: PushSubscriptionOptionsInit) => {
    const endpoint = `https://push.example/${++this.subscriptions}`;
    this.subscription = {
      endpoint,
      options: {
        applicationServerKey: (applicationServerKey as Uint8Array).buffer,
      },
      toJSON: () => ({
        endpoint,
        expirationTime: null,
        keys: { p256dh: "key", auth: "secret" },
      }),
      unsubscribe: async () => {
        this.subscription = null;
        return true;
      },
    } as unknown as PushSubscription;
    return this.subscription;
  };

  constructor() {
    const read = () => this.permission;
    vi.stubGlobal("PushManager", class {});
    vi.stubGlobal("Notification", {
      get permission() {
        return read();
      },
      requestPermission: async () => (this.permission = this.answer),
    });
    const registration = {
      pushManager: {
        getSubscription: async () => this.subscription,
        subscribe: this.subscribe,
      },
    };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        ready: Promise.resolve(registration),
        getRegistration: async () => registration,
      },
    });
  }
}

let browser: FakeBrowser;
let client: QueryClient;
const state = () => client.getQueryData(alertDevice.queryKey)?.state;
const known = () => db.state.subscriptions.map(({ endpoint }) => endpoint);

beforeEach(async () => {
  browser = new FakeBrowser();
  client = createQueryClient();
  startSession({
    access: `mock-access.${Date.now() + 86_400_000}.a`,
    refresh: "mock-refresh.a",
  });
  // The app always looks at it, as `Alerts` does.
  new QueryObserver(client, alertDevice).subscribe(() => {});
  await vi.waitFor(() => expect(state()).toBe("off"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

it("on tells the server, and off takes it back everywhere", async () => {
  await switchOn(client);
  expect(state()).toBe("on");
  expect(known()).toEqual(["https://push.example/1"]);
  // Nothing new: the browser that is there is used.
  await client.invalidateQueries();
  expect(known()).toHaveLength(1);

  await switchOff(client, client.getQueryData(alertDevice.queryKey)!);
  expect([state(), known(), browser.subscription]).toEqual(["off", [], null]);
});

it("a no stays a no, and a question that was closed can come again", async () => {
  browser.answer = "default";
  await switchOn(client);
  expect(state()).toBe("off");
  browser.answer = "denied";
  await switchOn(client);
  expect(state()).toBe("denied");
  expect(browser.subscriptions).toBe(0);
});

it("a push service that the server refuses leaves nothing behind", async () => {
  server.use(
    http.post("*/api/v1/alert/subscription/", () =>
      HttpResponse.json(
        { errors: [{ type: "validation_error", msg: "Not known." }] },
        { status: 400 },
      ),
    ),
  );
  await expect(switchOn(client)).rejects.toThrow("Not known.");
  expect([state(), browser.subscription]).toEqual(["off", null]);
});

it("a server with a new key gets a new subscription", async () => {
  await browser.subscribe({ applicationServerKey: new Uint8Array(65) });
  await switchOn(client);
  expect(known()).toContain("https://push.example/2");
  expect(browser.subscription?.endpoint).toBe("https://push.example/2");
});

it("what the server lost is told again when the app opens", async () => {
  await switchOn(client);
  db.state.subscriptions = [];
  client.clear();
  new QueryObserver(client, alertDevice).subscribe(() => {});
  await vi.waitFor(() => expect(state()).toBe("on"));
  expect(known()).toHaveLength(1);
});

it("one that the server has ended already is switched off", async () => {
  await switchOn(client);
  db.state.subscriptions = [];
  await switchOff(client, client.getQueryData(alertDevice.queryKey)!);
  expect([state(), browser.subscription]).toEqual(["off", null]);
});
