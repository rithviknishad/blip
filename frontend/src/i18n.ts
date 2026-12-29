// Adapted from ohcnetwork/care_fe (src/i18n.ts), MIT License,
// Copyright (c) 2024 Open Healthcare Network.
import i18n from "i18next";
import resourcesToBackend from "i18next-resources-to-backend";
import { initReactI18next } from "react-i18next";

/** One file for each feature: `public/locale/en/<namespace>.json`. */
export const NAMESPACES = [
  "common",
  "map",
  "hud",
  "mission",
  "chapter",
  "progress",
  "place",
  "director",
  "suggest",
  "nearby",
  "voice",
  "settings",
  "alerts",
  "agents",
  "area",
  "visited",
  "auth",
] as const;

export const i18nOptions = {
  lng: "en", // Everything on screen is in English: docs/adr/0018
  fallbackLng: "en",
  ns: NAMESPACES,
  defaultNS: "common",
  interpolation: { escapeValue: false }, // React escapes already
} as const;

export async function initI18n() {
  await i18n
    .use(initReactI18next)
    .use(
      resourcesToBackend(async (language: string, namespace: string) => {
        const response = await fetch(`/locale/${language}/${namespace}.json`);
        if (!response.ok) throw new Error(`No texts: ${language}/${namespace}`);
        return response.json();
      }),
    )
    .init(i18nOptions);
}
