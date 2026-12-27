/// <reference lib="webworker" />
/**
 * Lets the app open without a network: the app itself, and the parts of the map
 * that were on screen before. Answers of the API are not kept here. The saved
 * queries (`queryClient.ts`) are the only copy, so signing out has one place to
 * clear and the app always knows when it shows old data.
 */
import { answerAlerts } from "@/alerts/serviceWorker";
import { TILE_CACHE } from "@/lib/caches";
import { serveTiles } from "@/lib/tileCache";
import { keptPart } from "@/map/keptFile";
import { clientsClaim } from "workbox-core";
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";

declare const self: ServiceWorkerGlobalScope;

// An update replaces only these files. The other caches stay.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
clientsClaim();

self.addEventListener("message", (event) => {
  if ((event.data as { type?: string })?.type === "SKIP_WAITING")
    void self.skipWaiting();
});

answerAlerts(self);

registerRoute(
  new NavigationRoute(createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/tiles\//, /\.\w+$/],
  }),
);

registerRoute(
  ({ url, request }) =>
    url.pathname.endsWith(".pmtiles") && request.headers.has("range"),
  async ({ request }) =>
    (await keptPart(request)) ??
    serveTiles(await caches.open(TILE_CACHE), request),
);
