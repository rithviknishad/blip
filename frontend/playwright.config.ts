import { defineConfig, devices, type Project } from "@playwright/test";

import { worktreePort } from "./scripts/worktree.ts";

/**
 * - `iphone` and `desktop` run against the production build with the mock
 *   server in the page (`npm run build:mock`).
 * - `real` runs the same journey against the plain production build and a real
 *   backend on another origin, as in a deployment. `make check-e2e-real` starts
 *   one with a database of its own. It needs `npm run build` first.
 */
const api = process.env.BLIP_E2E_API;
const mockUrl = `http://localhost:${worktreePort(1)}`;
const realUrl = `http://localhost:${worktreePort(2)}`;

// GitHub's machines have no graphics card, so the processor paints each pixel of the map,
// and a frame took a second. There, the pictures are less sharp, which makes it three to
// five times as fast. The size of everything on the screen stays the same.
const slow = !!process.env.CI;

const iphone = {
  ...devices["iPhone 14"],
  viewport: { width: 390, height: 844 },
  ...(slow && { deviceScaleFactor: 1 }),
};

const real: Project = {
  name: "real",
  // The live journey asks the real AI, so it runs only by name.
  testMatch: process.env.BLIP_E2E_LIVE
    ? ["live.spec.ts"]
    : ["place.spec.ts", "day.spec.ts", "together.spec.ts", "chapter.spec.ts"],
  grepInvert: /@mock/,
  use: { ...iphone, baseURL: realUrl },
};
// Workers load this file too. Only the first process says it.
if (!api && process.env.TEST_WORKER_INDEX === undefined)
  console.log("Project `real` is skipped: BLIP_E2E_API is not set.\n");

// Vite lets one preview run for each mode of a project.
const preview = (
  mode: "mock" | "real",
  outDir: string,
  url: string,
  env?: Record<string, string>,
) => ({
  command: `npx vite preview --mode ${mode} --outDir ${outDir} --port ${new URL(url).port} --strictPort`,
  url,
  env: { ...env, BLIP_FIXTURES: "1" },
  reuseExistingServer: false,
});

// Such as 1/8: an eighth of the tests, so that eight machines share them.
const [current, total] = (process.env.BLIP_SHARD ?? "").split("/").map(Number);

export default defineConfig({
  testDir: "./tests/journeys",
  globalSetup: "./tests/helpers/oneAtATime.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // One browser at a time gets the whole slow machine. Otherwise, half the cores.
  workers: slow ? 1 : undefined,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  // The longer limits end a test that hangs. They don't measure speed.
  timeout: slow ? 120_000 : 30_000,
  expect: { timeout: slow ? 20_000 : 5_000 },
  shard: !api && total ? { current, total } : null,
  use: { baseURL: mockUrl, locale: "en-US", trace: "retain-on-failure" },
  projects: [
    {
      name: "iphone",
      // Wide-screen journeys (the board, 1L) run on the desktop project only.
      testIgnore: ["desktop.spec.ts", "live.spec.ts"],
      use: iphone,
    },
    {
      name: "desktop",
      // Phone-only journeys (the legend) are for the phone project.
      testIgnore: ["*-phone.spec.ts", "live.spec.ts"],
      use: {
        ...devices["Desktop Chrome"],
        channel: "chromium",
        viewport: { width: 1440, height: 900 },
        ...(slow && {
          deviceScaleFactor: 0.5,
          launchOptions: { args: ["--webgl-antialiasing-mode=none"] },
        }),
      },
    },
    ...(api ? [real] : []),
  ],
  webServer: [
    preview("mock", "dist-mock", mockUrl),
    ...(api
      ? [preview("real", "dist", realUrl, { BLIP_CONFIG_API_URL: api })]
      : []),
  ],
});
