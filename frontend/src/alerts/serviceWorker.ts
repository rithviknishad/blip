/// <reference lib="webworker" />
/** Shows an alert, and does what a tap on it asks for. Runs without the app. */
import { keepDoneTap } from "@/alerts/doneTaps";
import { alertLine, type NoticeTexts } from "@/alerts/line";
import type { AlertMessage } from "@/alerts/types";
import { matchPrecache } from "workbox-precaching";

/** Tells an app that is open what was tapped. */
export interface AlertTap {
  type: "blip-alert";
  /** Null for the map. */
  mission_id: string | null;
}

const TEXTS = "/locale/en/alerts.json";
const ICON = "/icons/icon-192.png";

/** The words are kept with the app, so they are here without a network too. */
async function noticeTexts() {
  const saved = (await matchPrecache(TEXTS)) ?? (await fetch(TEXTS));
  return ((await saved.json()) as { notice: NoticeTexts }).notice;
}

/** `YYYY-MM-DD` on the clock of the device. */
function today() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

export async function showAlert(
  { registration }: Pick<ServiceWorkerGlobalScope, "registration">,
  message: AlertMessage,
) {
  const texts = await noticeTexts();
  const { kind, mission_id, occurrence_date } = message;
  // Only the newest about a mission stays: the older one is over.
  for (const old of await registration.getNotifications())
    if (mission_id && (old.data as AlertMessage)?.mission_id === mission_id)
      old.close();
  const options: NotificationOptions & {
    /** Not on an iPhone. */
    actions?: { action: string; title: string }[];
  } = {
    body: alertLine(message, texts, today()),
    icon: ICON,
    data: message,
    // The same alert twice would be one notification.
    tag: [kind, mission_id, occurrence_date].join(" "),
    actions:
      mission_id && occurrence_date
        ? [{ action: "done", title: texts.done }]
        : [],
  };
  await registration.showNotification(message.title || "Blip", options);
}

export async function openAlert(
  { clients }: Pick<ServiceWorkerGlobalScope, "clients">,
  { mission_id, occurrence_date }: AlertMessage,
  action: string,
  keep = keepDoneTap,
) {
  const done = action === "done" && mission_id && occurrence_date;
  if (done) await keep({ mission_id, occurrence_date });
  // A finished mission needs no card. The map says "Mission complete".
  const target = done ? null : mission_id;
  const [open] = await clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  if (!open) {
    await clients.openWindow(target ? `/missions/${target}` : "/");
    return;
  }
  const tap: AlertTap = { type: "blip-alert", mission_id: target };
  open.postMessage(tap);
  // A browser can refuse it. The app has the message all the same.
  await open.focus().catch(() => undefined);
}

export function answerAlerts(worker: ServiceWorkerGlobalScope) {
  worker.addEventListener("push", (event) => {
    const message = event.data?.json() as AlertMessage | undefined;
    if (message) event.waitUntil(showAlert(worker, message));
  });
  worker.addEventListener("notificationclick", (event) => {
    const { notification, action } = event;
    notification.close();
    event.waitUntil(
      openAlert(worker, notification.data as AlertMessage, action),
    );
  });
}
