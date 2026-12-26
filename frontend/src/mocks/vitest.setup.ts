import "@testing-library/jest-dom/vitest";

import { setConfig } from "@/config";
import { i18nOptions, NAMESPACES } from "@/i18n";
import { db, server } from "@/mocks/server";
import { queryClient } from "@/Utils/request/queryClient";
import { cleanup } from "@testing-library/react";
import i18n from "i18next";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { initReactI18next } from "react-i18next";
import { afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest";

const english = Object.fromEntries(
  NAMESPACES.map((name) => [
    name,
    JSON.parse(
      readFileSync(
        join(import.meta.dirname, `../../public/locale/en/${name}.json`),
        "utf8",
      ),
    ),
  ]),
);

beforeAll(async () => {
  // Not in jsdom. Tests that need a wide screen replace it.
  window.matchMedia ??= (media) =>
    ({
      matches: false,
      media,
      addEventListener: () => {},
      removeEventListener: () => {},
    }) as unknown as MediaQueryList;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  await i18n
    .use(initReactI18next)
    .init({ ...i18nOptions, lng: "en", resources: { en: english } });
  server.listen({ onUnhandledFrame: "error" });
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  queryClient.clear();
  db.reset();
  setConfig({
    api_url: "http://api.test",
    tiles_url: null,
    map_center: { latitude: 0, longitude: 0 },
    map_zoom: 2,
  });
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.useRealTimers();
});

afterAll(() => server.close());
