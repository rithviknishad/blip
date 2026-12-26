/**
 * Settings of one deployment, read from `/config.json` when the app starts.
 * The page is served from a different host than the API, and neither host name
 * may be in the build, so nothing here has a built-in value.
 *
 * `public/config.example.json` shows the file. `npm run dev` and `npm run
 * preview` serve that example unless `public/config.json` (git-ignored) exists.
 */
import { STORAGE_KEYS } from "@/lib/storage";
import { z } from "zod";

const configSchema = z.object({
  /** Origin of the API, such as `https://api.example.com`. Empty means the same origin as the page. */
  api_url: z.string().transform((url) => url.replace(/\/+$/, "")),
  /**
   * The folder with the map: `world.pmtiles`, and below it the files of the
   * areas that are unlocked.
   */
  tiles_base: z
    .string()
    .transform((url) => url.replace(/\/*$/, "/"))
    .default("/tiles/"),
  /**
   * The one map file of an older installation. Its ground counts as unlocked.
   * It is kept on the device for good, so give a new one a new name.
   */
  tiles_url: z.string().nullish(),
  /** Where the map opens. */
  map_center: z
    .object({ latitude: z.number(), longitude: z.number() })
    .default({ latitude: 0, longitude: 0 }),
  map_zoom: z.number().min(0).max(20).default(2),
});

export type AppConfig = z.output<typeof configSchema>;

/** Wait this long for the network when an earlier config is saved. */
const PATIENCE_MS = 1500;

let current: AppConfig | undefined;

export function getConfig(): AppConfig {
  if (!current) throw new Error("loadConfig() has not finished");
  return current;
}

export function setConfig(config: z.input<typeof configSchema>) {
  current = configSchema.parse(config);
}

function savedConfig() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.config);
    return configSchema.safeParse(JSON.parse(saved ?? "null")).data;
  } catch {
    return undefined;
  }
}

async function fetchConfig(signal?: AbortSignal) {
  const response = await fetch("/config.json", { cache: "no-store", signal });
  if (!response.ok) throw new Error(`/config.json answered ${response.status}`);
  const raw: unknown = await response.json();
  const config = configSchema.parse(raw);
  localStorage.setItem(STORAGE_KEYS.config, JSON.stringify(raw));
  return config;
}

/** Uses the last known config when the network is slow or gone. */
export async function loadConfig() {
  const saved = savedConfig();
  try {
    current = await fetchConfig(
      saved ? AbortSignal.timeout(PATIENCE_MS) : undefined,
    );
  } catch (error) {
    if (!saved) throw error;
    current = saved;
  }
  return current;
}
