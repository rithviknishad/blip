// Makes every translation key a type, so a wrong key fails `npm run typecheck`.
import type agents from "../public/locale/en/agents.json";
import type alerts from "../public/locale/en/alerts.json";
import type area from "../public/locale/en/area.json";
import type auth from "../public/locale/en/auth.json";
import type chapter from "../public/locale/en/chapter.json";
import type common from "../public/locale/en/common.json";
import type director from "../public/locale/en/director.json";
import type hud from "../public/locale/en/hud.json";
import type map from "../public/locale/en/map.json";
import type mission from "../public/locale/en/mission.json";
import type nearby from "../public/locale/en/nearby.json";
import type place from "../public/locale/en/place.json";
import type progress from "../public/locale/en/progress.json";
import type settings from "../public/locale/en/settings.json";
import type suggest from "../public/locale/en/suggest.json";
import type visited from "../public/locale/en/visited.json";
import type voice from "../public/locale/en/voice.json";

declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "common";
    resources: {
      agents: typeof agents;
      alerts: typeof alerts;
      area: typeof area;
      auth: typeof auth;
      chapter: typeof chapter;
      common: typeof common;
      director: typeof director;
      hud: typeof hud;
      map: typeof map;
      mission: typeof mission;
      nearby: typeof nearby;
      place: typeof place;
      progress: typeof progress;
      settings: typeof settings;
      suggest: typeof suggest;
      visited: typeof visited;
      voice: typeof voice;
    };
  }
}
