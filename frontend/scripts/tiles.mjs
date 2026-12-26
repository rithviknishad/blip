// npm run tiles : links the map extract named by BLIP_TILES into public/tiles/.
// The folder is git-ignored. Without tiles the app still runs and shows land only.
import { copyFileSync, existsSync, linkSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const source = process.env.BLIP_TILES;
if (!source) {
  console.error("Set BLIP_TILES to the path of a .pmtiles file.");
  process.exit(1);
}
const from = resolve(source.replace(/^~(?=\/)/, process.env.HOME ?? "~"));
if (!existsSync(from)) {
  console.error(`No file at ${from}`);
  process.exit(1);
}

const folder = join(dirname(fileURLToPath(import.meta.url)), "../public/tiles");
const to = join(folder, "city.pmtiles");
mkdirSync(folder, { recursive: true });
rmSync(to, { force: true });
try {
  linkSync(from, to); // no extra disk space
} catch {
  copyFileSync(from, to); // another disk
}
console.log(`public/tiles/city.pmtiles is ready`);
