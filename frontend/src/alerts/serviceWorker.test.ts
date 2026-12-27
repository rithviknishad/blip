import { alertLine } from "@/alerts/line";
import { answerAlerts, openAlert, showAlert } from "@/alerts/serviceWorker";
import type { AlertMessage } from "@/alerts/types";
import contract from "@contracts/alert-message.json";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const texts = readFileSync(
  join(import.meta.dirname, "../../public/locale/en/alerts.json"),
  "utf8",
);
const { notice } = JSON.parse(texts);
vi.mock("workbox-precaching", () => ({
  matchPrecache: () => Promise.resolve(new Response(texts)),
}));

const cases = contract.cases as { message: AlertMessage; line: string }[];
const [starts] = cases.map(({ message }) => message);

/** A phone with these notifications on it. */
function phone(shown: { data: AlertMessage; close: () => void }[] = []) {
  const showNotification = vi.fn(
    (_title: string, _options: NotificationOptions) => Promise.resolve(),
  );
  const registration = {
    getNotifications: () => Promise.resolve(shown),
    showNotification,
  } as unknown as ServiceWorkerRegistration;
  return { registration, showNotification };
}

describe("a notification", () => {
  it.each(cases)("says $line", async ({ message, line }) => {
    const { registration, showNotification } = phone();
    await showAlert({ registration }, message);
    expect(showNotification).toHaveBeenCalledOnce();
    const [title, options] = showNotification.mock.calls[0];
    expect([title, options.body]).toEqual([message.title, line]);
    // A test is about no turn, so there is nothing to finish.
    expect((options as { actions: unknown }).actions).toEqual(
      message.kind === "test" ? [] : [{ action: "done", title: "Done" }],
    );
  });

  it("says the day when it is not today", () => {
    const due = {
      ...starts,
      kind: "overdue",
      about: "2026-12-28T17:00",
    } as const;
    expect(alertLine(due, notice, "2026-12-28")).toBe("Was due at 5:00 PM");
    expect(alertLine(due, notice, "2026-12-29")).toBe(
      "Was due on Monday, 5:00 PM",
    );
  });

  it("takes the place of an older one about the same mission", async () => {
    const [mine, other] = [vi.fn(), vi.fn()];
    const { registration, showNotification } = phone([
      { data: { ...starts, occurrence_date: "2026-12-26" }, close: mine },
      { data: { ...starts, mission_id: "another" }, close: other },
    ]);
    await showAlert({ registration }, starts);
    expect(mine).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
    expect(showNotification).toHaveBeenCalledOnce();
  });

  it("without a mission has the name of the app", async () => {
    const { registration, showNotification } = phone();
    const message = { ...cases.at(-1)!.message, title: "", mission_id: null };
    await showAlert({ registration }, message);
    expect(showNotification.mock.calls[0][0]).toBe("Blip");
  });
});

describe("a tap", () => {
  const order: string[] = [];
  const keep = vi.fn(async () => void order.push("keep"));
  const app = {
    postMessage: vi.fn(() => void order.push("tell")),
    focus: vi.fn(async () => void order.push("focus")),
  };
  const openWindow = vi.fn(async () => void order.push("open"));
  const clients = (open: unknown[]) =>
    ({
      clients: { matchAll: () => Promise.resolve(open), openWindow },
    }) as unknown as ServiceWorkerGlobalScope;
  const path = `/missions/${starts.mission_id}`;

  beforeEach(() => {
    order.length = 0;
    vi.clearAllMocks();
  });

  it("opens the mission when the app is closed", async () => {
    await openAlert(clients([]), starts, "", keep);
    expect(openWindow).toHaveBeenCalledWith(path);
    expect(keep).not.toHaveBeenCalled();
  });

  it("shows the mission in an app that is open", async () => {
    await openAlert(clients([app]), starts, "", keep);
    expect(app.postMessage).toHaveBeenCalledWith({
      type: "blip-alert",
      mission_id: starts.mission_id,
    });
    expect(order).toEqual(["tell", "focus"]);
  });

  it("on Done leaves a note first, and then opens the map", async () => {
    await openAlert(clients([]), starts, "done", keep);
    const { mission_id, occurrence_date } = starts;
    expect(keep).toHaveBeenCalledWith({ mission_id, occurrence_date });
    expect(openWindow).toHaveBeenCalledWith("/");
    expect(order).toEqual(["keep", "open"]);
  });

  it("goes to the map without a mission", async () => {
    await openAlert(clients([]), { ...starts, mission_id: null }, "", keep);
    expect(openWindow).toHaveBeenCalledWith("/");
  });

  it("closes the notification", () => {
    const listeners = new Map<string, (event: unknown) => void>();
    answerAlerts({
      ...clients([]),
      addEventListener: (type: string, listener: (event: unknown) => void) =>
        listeners.set(type, listener),
    } as unknown as ServiceWorkerGlobalScope);
    const close = vi.fn();
    const waitUntil = vi.fn();
    listeners.get("notificationclick")!({
      notification: { data: starts, close },
      action: "",
      waitUntil,
    });
    expect(close).toHaveBeenCalledOnce();
    expect(waitUntil).toHaveBeenCalledOnce();
  });
});
