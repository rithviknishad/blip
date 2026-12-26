import i18n from "i18next";
import { toast } from "sonner";
import { registerSW } from "virtual:pwa-register";

/** Checks for a new version this often while the app stays open. */
const UPDATE_CHECK_MS = 60 * 60_000;

/**
 * Makes the app work offline. A new version waits until the user agrees, so
 * the screen never reloads in the middle of something. Saved data and map
 * tiles are not touched by an update.
 */
export function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  const update = registerSW({
    onNeedRefresh() {
      toast(i18n.t("common:update_ready"), {
        duration: Infinity,
        action: {
          label: i18n.t("common:actions.update"),
          onClick: () => void update(true),
        },
      });
    },
    onRegisteredSW(_url, registration) {
      if (registration)
        setInterval(() => void registration.update(), UPDATE_CHECK_MS);
    },
  });
}
