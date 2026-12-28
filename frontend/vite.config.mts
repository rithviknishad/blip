import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import type { ServerResponse } from "node:http";
import path from "node:path";
import { build, type Connect, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

import { worktreePort } from "./scripts/worktree.ts";

const here = import.meta.dirname;
const contracts = path.resolve(here, "../docs/contracts");
const design = path.resolve(here, "../docs/design");

/** One small extract does for the city file and for the area it lies in. */
const CITY = "tests/fixtures/map.pmtiles";
const MAP_FIXTURES: Record<string, string> = {
  "city.pmtiles": CITY,
  "areas/10-728-483-20261224.pmtiles": CITY,
};

/** Reads one colour out of the design tokens, for files that cannot use CSS variables. */
function token(name: string) {
  const css = readFileSync(path.join(design, "tokens.css"), "utf8");
  const value = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i").exec(css)?.[1];
  if (!value) throw new Error(`tokens.css has no hex colour --${name}`);
  return value;
}

/**
 * Serves the two files that belong to a deployment while developing and testing:
 *
 * - `/config.json`: your `public/config.json` if there is one, else the example.
 *   BLIP_CONFIG_API_URL puts the API on another origin, as a deployment does.
 * - `/tiles/`: what is in your `public/tiles/`, where `npm run tiles` links the
 *   city, else small extracts of public map data, so a fresh clone has a map too.
 *
 * Browser tests set BLIP_FIXTURES, which leaves out your own files. Neither is
 * part of the build.
 */
function localFiles(): Plugin {
  const { BLIP_CONFIG_API_URL: api_url, BLIP_FIXTURES } = process.env;
  const choose = (own: string, other: string) => {
    const file = path.join(here, own);
    return !BLIP_FIXTURES && existsSync(file) ? file : path.join(here, other);
  };

  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = req.url?.split("?")[0];
    if (url === "/config.json") {
      const file = choose("public/config.json", "public/config.example.json");
      const config = JSON.parse(readFileSync(file, "utf8")) as object;
      res.setHeader("Content-Type", "application/json");
      res.setHeader("Cache-Control", "no-store");
      return res.end(JSON.stringify(api_url ? { ...config, api_url } : config));
    }
    const map = /^\/tiles\/((?:[\w-]+\/)*[\w-]+\.pmtiles)$/.exec(
      url ?? "",
    )?.[1];
    if (!map) return next();
    const file = choose(
      `public/tiles/${map}`,
      MAP_FIXTURES[map] ?? `tests/fixtures/${map}`,
    );
    if (existsSync(file)) return sendPart(file, req, res);
    return res.writeHead(404).end();
  };
  return {
    name: "blip-local-files",
    configureServer: (server) => void server.middlewares.use(middleware),
    configurePreviewServer: (server) => void server.middlewares.use(middleware),
  };
}

/**
 * The preview answers with the security policy of the deployment, so that every
 * browser test runs under it. The policy itself is only in the server's config.
 */
function deployedPolicy(): Plugin {
  return {
    name: "blip-deployed-policy",
    configurePreviewServer(server) {
      const file = path.resolve(here, "../deploy/web/default.conf.template");
      const policy = /map "" \$policy \{\s+default "([^"]+)"/.exec(
        readFileSync(file, "utf8"),
      )?.[1];
      if (!policy) throw new Error(`${file} has no security policy`);
      const { BLIP_CONFIG_API_URL: api = "" } = process.env;
      const filled = policy.replace("${BLIP_CONNECT_SRC}", api);
      server.middlewares.use((_req, res, next) => {
        res.setHeader("Content-Security-Policy", filled);
        next();
      });
    },
  };
}

/**
 * `tests/pages/` has pages for what only a real browser can show, such as the
 * microphone. The preview builds them when a browser test asks for one, so they run
 * as the app does, under the same policy, and are never part of its build.
 */
function testPages(): Plugin {
  const folder = "tests/pages";
  const buildPages = async () => {
    const result = await build({
      configFile: false,
      root: here,
      logLevel: "warn",
      resolve: { alias: { "@": path.resolve(here, "src") } },
      worker: { format: "es" },
      build: {
        write: false,
        target: "es2023",
        assetsDir: `${folder}/assets`,
        rolldownOptions: {
          input: ["audio.html", "sounds.html"].map((page) =>
            path.join(here, folder, page),
          ),
        },
      },
    });
    const { output } = result as Extract<typeof result, { output: unknown }>;
    return new Map(
      output.map((file) => [
        `/${file.fileName}`,
        file.type === "chunk" ? file.code : file.source,
      ]),
    );
  };
  let pages: ReturnType<typeof buildPages> | undefined;
  return {
    name: "blip-test-pages",
    configurePreviewServer(server) {
      if (!process.env.BLIP_FIXTURES) return;
      server.middlewares.use(`/${folder}`, (req, res, next) => {
        const send = (files: Awaited<ReturnType<typeof buildPages>>) => {
          const file = files.get(req.originalUrl!);
          if (file === undefined) return next();
          const type = req.originalUrl!.endsWith(".html")
            ? "html"
            : "javascript";
          res.setHeader("Content-Type", `text/${type}`);
          res.end(file);
        };
        (pages ??= buildPages()).then(send).catch(next);
      });
    },
  };
}

/** A map file is read in pieces, with one `Range` for each. */
function sendPart(
  file: string,
  { headers }: Connect.IncomingMessage,
  res: ServerResponse,
) {
  const { size, mtimeMs } = statSync(file);
  const range = /^bytes=(\d+)-(\d*)$/.exec(headers.range ?? "");
  const start = range ? Number(range[1]) : 0;
  const end = Math.min(range?.[2] ? Number(range[2]) : size - 1, size - 1);
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("ETag", `"${size}-${Math.round(mtimeMs)}"`);
  if (start > end) {
    res.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
    return;
  }
  if (range) res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
  res.writeHead(range ? 206 : 200, { "Content-Length": end - start + 1 });
  createReadStream(file, { start, end }).pipe(res);
}

/** Puts the HUD colour into index.html, so the token file stays the only source. */
function themeColour(): Plugin {
  return {
    name: "blip-theme-colour",
    transformIndexHtml: (html) => html.replaceAll("%HUD%", token("hud")),
  };
}

// In development the page and the API share an origin through this proxy, so no
// CORS setup is needed. BLIP_API points at another backend.
const proxy = {
  "/api": {
    target: process.env.BLIP_API ?? "http://127.0.0.1:8000",
    changeOrigin: true,
  },
};

export default defineConfig({
  define: {
    // Always defined, so a production build drops the mock server as dead code.
    "import.meta.env.VITE_MOCK": JSON.stringify(process.env.VITE_MOCK ?? ""),
  },
  resolve: {
    alias: {
      "@": path.resolve(here, "src"),
      "@contracts": contracts,
      "@design": design,
    },
  },
  server: {
    port: worktreePort(0),
    fs: { allow: [here, contracts, design] },
    proxy,
  },
  preview: { proxy },
  worker: { format: "es" },
  build: {
    target: "es2023",
    chunkSizeWarningLimit: 1200,
    // A font inside the CSS is a data URL, which the security policy refuses.
    assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined),
  },
  plugins: [
    deployedPolicy(),
    localFiles(),
    testPages(),
    themeColour(),
    tailwindcss(),
    // Must run before react(). Writes src/routeTree.gen.ts.
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
      routesDirectory: "./src/routes",
      generatedRouteTree: "./src/routeTree.gen.ts",
      quoteStyle: "double",
      semicolons: true,
    }),
    react(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "service-worker.ts",
      injectRegister: false,
      injectManifest: {
        // The plugin's default leaves out translations, fonts and icons.
        globPatterns: ["**/*.{js,css,html,json,woff2,svg,png}"],
        // config.json belongs to the deployment. Tiles have their own cache.
        globIgnores: ["config*.json", "tiles/**"],
        maximumFileSizeToCacheInBytes: 4_000_000,
      },
      manifest: {
        id: "/",
        name: "Blip",
        short_name: "Blip",
        description: "Your day as missions on a map.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "any",
        background_color: token("hud"),
        theme_color: token("hud"),
        icons: [
          { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml" },
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
    }),
  ],
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.{ts,tsx}", "tests/lint/**/*.test.ts"],
    setupFiles: ["./src/mocks/fixedDay.ts", "./src/mocks/vitest.setup.ts"],
    restoreMocks: true,
    // To end a test that hangs. GitHub's machines are slower than ours.
    testTimeout: process.env.CI ? 30_000 : 5_000,
  },
});
