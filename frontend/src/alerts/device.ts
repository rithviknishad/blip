/** Whether this browser shows alerts, and how to switch that on and off. */
import alertApi from "@/alerts/alertApi";
import query, { callApi } from "@/Utils/request/query";
import { HTTPError, NetworkError } from "@/Utils/request/types";
import { queryOptions, type QueryClient } from "@tanstack/react-query";

export type DeviceState =
  | "on"
  | "off"
  /** The user, or the device, has said no. Only its settings can change that. */
  | "denied"
  /** An iPhone shows alerts only for an app on the home screen. */
  | "home_screen"
  | "unsupported";

export interface AlertDevice {
  state: DeviceState;
  /** The server's ID for this browser. Null while it could not be told. */
  id: string | null;
  endpoint: string | null;
}

/** How long the app's service worker may take to be ready. */
const READY_MS = 10_000;

export const alertSettings = queryOptions({
  queryKey: ["alert-settings"],
  queryFn: query(alertApi.settings),
  // A plan has to follow them also when the app opens without a network.
  meta: { persist: true },
});

/**
 * Looked at each time the app comes back, because the user may have changed the
 * permission outside. The server is told about a subscription once in each run:
 * it can have lost it, or the user may have signed in again.
 */
export const alertDevice = queryOptions({
  queryKey: ["alert-device"],
  queryFn: async ({ client }): Promise<AlertDevice> => {
    const nothing = { id: null, endpoint: null };
    if (needsHomeScreen()) return { ...nothing, state: "home_screen" };
    if (!isSupported()) return { ...nothing, state: "unsupported" };
    if (Notification.permission === "denied")
      return { ...nothing, state: "denied" };
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription || Notification.permission !== "granted")
      return { ...nothing, state: "off" };
    const { endpoint } = subscription;
    const known = client.getQueryData<AlertDevice>(alertDevice.queryKey);
    if (known?.id && known.endpoint === endpoint) return known;
    try {
      const { id } = await callApi(alertApi.subscribe, {
        body: subscription.toJSON(),
      });
      return { state: "on", id, endpoint };
    } catch (error) {
      if (error instanceof NetworkError)
        return { state: "on", id: null, endpoint };
      throw error;
    }
  },
});

const isSupported = () =>
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

/**
 * Browsers of Apple have `standalone`, and it is false in a tab. A Mac shows alerts
 * from a tab as well, and has no touch screen.
 */
const needsHomeScreen = () =>
  (navigator as { standalone?: boolean }).standalone === false &&
  navigator.maxTouchPoints > 1;

/** The app's service worker, as soon as it can receive something. */
function readyWorker() {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("No service worker")), READY_MS),
    ),
  ]);
}

function bytesOf(key: string) {
  const text = atob(key.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(text, (char) => char.charCodeAt(0));
}

const isSame = (one: ArrayBuffer | null | undefined, other: Uint8Array) =>
  !!one && new Uint8Array(one).join() === other.join();

/** Call it in the tap itself: Safari asks the user only then. */
export async function switchOn(client: QueryClient): Promise<void> {
  if ((await Notification.requestPermission()) !== "granted")
    return look(client);
  const { public_key } = await client.ensureQueryData(alertSettings);
  const key = bytesOf(public_key);
  const { pushManager } = await readyWorker();
  const old = await pushManager.getSubscription();
  // A server with a new database has a new key.
  if (old && !isSame(old.options.applicationServerKey, key))
    await old.unsubscribe();
  const subscription = await pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  await look(client);
  const refused = client.getQueryState(alertDevice.queryKey)?.error;
  if (!refused) return;
  // The server does not know this push service, so nothing would ever come.
  await subscription.unsubscribe();
  await look(client);
  throw refused;
}

export async function switchOff(
  client: QueryClient,
  { id }: AlertDevice,
): Promise<void> {
  try {
    if (id) await callApi(alertApi.unsubscribe, { pathParams: { id } });
  } catch (error) {
    // One that is not there has ended already.
    if (!(error instanceof HTTPError && error.status === 404)) throw error;
  }
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  await subscription?.unsubscribe();
  await look(client);
}

/** Looks at this browser again, and then at how many there are. */
async function look(client: QueryClient) {
  await client.invalidateQueries({ queryKey: alertDevice.queryKey });
  await client.invalidateQueries({ queryKey: alertSettings.queryKey });
}
