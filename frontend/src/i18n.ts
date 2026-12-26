// Adapted from ohcnetwork/care_fe (src/i18n.ts), MIT License,
// Copyright (c) 2024 Open Healthcare Network.
import { STORAGE_KEYS } from "@/lib/storage";
import i18n from "i18next";
import LanguageDetector from "i18next-browser-languagedetector";
import resourcesToBackend from "i18next-resources-to-backend";
import { initReactI18next } from "react-i18next";

export const LANGUAGES = { en: "English", ml: "മലയാളം" } as const;
export type Language = keyof typeof LANGUAGES;

/** One file for each feature: `public/locale/<language>/<namespace>.json`. */
export const NAMESPACES = [
  "common",
  "map",
  "hud",
  "mission",
  "place",
  "director",
  "voice",
  "settings",
  "auth",
] as const;

export const i18nOptions = {
  fallbackLng: "en",
  supportedLngs: Object.keys(LANGUAGES),
  load: "languageOnly",
  ns: NAMESPACES,
  defaultNS: "common",
  interpolation: { escapeValue: false }, // React escapes already
} as const;

export async function initI18n() {
  i18n.on("languageChanged", (language) => {
    document.documentElement.lang = language;
  });
  await i18n
    .use(LanguageDetector)
    .use(initReactI18next)
    .use(
      resourcesToBackend(async (language: string, namespace: string) => {
        const response = await fetch(`/locale/${language}/${namespace}.json`);
        if (!response.ok) throw new Error(`No texts: ${language}/${namespace}`);
        return response.json();
      }),
    )
    .init({
      ...i18nOptions,
      detection: {
        order: ["localStorage", "navigator"],
        lookupLocalStorage: STORAGE_KEYS.language,
        caches: [],
      },
    });
}
