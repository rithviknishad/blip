/**
 * Bundles the server into one file, dist/server.mjs, with the parts of the app that it
 * uses. Writes the licences of the libraries in it to LICENSES/mcp.txt.
 *
 *     node build.mjs            write both
 *     node build.mjs --check    write the bundle, and fail if the licences are out of date
 */
import { build } from "esbuild";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const here = import.meta.dirname;
const LICENCES = path.join(here, "../LICENSES/mcp.txt");

const { metafile } = await build({
  absWorkingDir: here,
  entryPoints: ["src/server.ts"],
  outfile: "dist/server.mjs",
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  // For the files of the app too, so that they get this server's query.ts.
  tsconfig: "tsconfig.json",
  // Some libraries still use `require` for the modules of Node.
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
  metafile: true,
  logLevel: "warning",
});

const [output] = Object.values(metafile.outputs);
const folders = new Set(
  Object.entries(output.inputs)
    .filter(([, { bytesInOutput }]) => bytesInOutput > 0)
    .flatMap(([file]) => {
      const found = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(file);
      return found ? [found[1]] : [];
    }),
);
const notices = [...folders].sort().map((folder) => {
  const at = path.join(here, folder);
  const { name, license } = JSON.parse(
    readFileSync(path.join(at, "package.json"), "utf8"),
  );
  const file = readdirSync(at).find((item) => /^licen[cs]e/i.test(item));
  if (!file) throw new Error(`${name} has no licence file`);
  const text = readFileSync(path.join(at, file), "utf8").trim();
  return `${name} (${license})\n\n${text}\n`;
});
const next = `The image of Blip's MCP server holds parts of these libraries.\nWritten by mcp/build.mjs.\n\n${notices.join(`\n${"-".repeat(72)}\n\n`)}`;

if (!process.argv.includes("--check")) writeFileSync(LICENCES, next);
else if (!existsSync(LICENCES) || readFileSync(LICENCES, "utf8") !== next) {
  console.error(
    "Out of date: LICENSES/mcp.txt. Run `npm --prefix mcp run build`.",
  );
  process.exit(1);
}
console.log(
  `dist/server.mjs: ${Math.round(output.bytes / 1024)} kB, ${folders.size} libraries`,
);
