import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Connect, Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

import { worktreePort } from "./scripts/worktree.ts";

const here = import.meta.dirname;
const contracts = path.resolve(here, "../docs/contracts");
const design = path.resolve(here, "../docs/design");

/** Reads one colour out of the design tokens, for files that cannot use CSS variables. */
function token(name: string) {
  const css = readFileSync(path.join(design, "tokens.css"), "utf8");
  const value = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i").exec(css)?.[1];
  if (!value) throw new Error(`tokens.css has no hex colour --${name}`);
  return value;
}

/**
 * Serves `/config.json` while developing and testing: your own
 * `public/config.json` if there is one, else the committed example. A real
 * deployment must supply the file itself, so this is not part of the build.
 * BLIP_CONFIG_API_URL puts the API on another origin, as a deployment does.
 */
function localConfig(): Plugin {
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    if (req.url?.split("?")[0] !== "/config.json") return next();
    const own = path.join(here, "public/config.json");
    const file = existsSync(own)
      ? own
      : path.join(here, "public/config.example.json");
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    const api_url = process.env.BLIP_CONFIG_API_URL;
    const config = readFileSync(file, "utf8");
    res.end(
      api_url
        ? JSON.stringify({ ...(JSON.parse(config) as object), api_url })
        : config,
    );
  };
  return {
    name: "blip-local-config",
    configureServer: (server) => void server.middlewares.use(middleware),
    configurePreviewServer: (server) => void server.middlewares.use(middleware),
  };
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
  build: { target: "es2023", chunkSizeWarningLimit: 1200 },
  plugins: [
    localConfig(),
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
    setupFiles: ["./src/mocks/vitest.setup.ts"],
    restoreMocks: true,
  },
});
