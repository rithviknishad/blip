/**
 * Shows a part of the app that is not wired up yet over the real map, checks
 * its accessibility, and takes its pictures. Used by the scripts next to it.
 *
 * It starts the app with the mock server, so nothing else has to run.
 */
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = join(import.meta.dirname, "../../..");
const frontend = join(root, "frontend");
const require = createRequire(join(frontend, "package.json"));

process.env.VITE_MOCK = "1";
process.env.BLIP_FIXTURES = "1";
process.chdir(frontend);
const { chromium } = require("@playwright/test");
const { createServer } = await import(
  pathToFileURL(join(frontend, "node_modules/vite/dist/node/index.js"))
);
const helper = (name) => import(join(frontend, "tests/helpers", name));
const app = await helper("app.ts");
const { default: oneAtATime } = await helper("oneAtATime.ts");

export const SIZES = {
  phone: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
};

/** The app, signed in, at 6:20 on Monday in the sample world. */
async function openApp(browser, origin, size, theme, options = {}) {
  const context = await browser.newContext({
    viewport: SIZES[size],
    baseURL: origin,
    locale: "en-US",
    ...options,
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log(`uncaught: ${error.message}`));
  await app.setSampleTime(page);
  await app.standInSampleWorld(page);
  await page.addInitScript((value) => {
    localStorage.setItem("blip.map-theme", JSON.stringify(value));
  }, theme);
  await app.signIn(page, { project: { name: "mock" } });
  await page.locator(".mk-wrap").first().waitFor();
  await app.settledMap(page);
  // The copy of React that the page uses. Its address has a number in it.
  await page.evaluate(async () => {
    const source = await (await fetch("/src/App.tsx")).text();
    const [, folder, hash] = /"([^"]*\/deps\/)react_jsx[^"?]*(\?v=\w+)"/.exec(
      source,
    );
    const load = async (name) =>
      (await import(`${folder}${name}.js${hash}`)).default;
    window.lab = {
      react: await load("react"),
      dom: await load("react-dom_client"),
    };
  });
  return page;
}

/** Puts the pictures side by side on one sheet, each with its name. */
async function sheet(browser, file, pictures, columns, width) {
  const page = await browser.newPage({
    viewport: { width: columns * (width + 12) + 12, height: 100 },
  });
  const cells = pictures
    .map(
      ({ name, data }) =>
        `<figure><figcaption>${name}</figcaption><img width="${width}" src="data:image/png;base64,${data.toString("base64")}"></figure>`,
    )
    .join("");
  await page.setContent(
    `<style>body{margin:12px;display:grid;grid-template-columns:repeat(${columns},${width}px);gap:12px;background:#777;font:13px system-ui}figure{margin:0}img{display:block;margin-top:4px}</style>${cells}`,
  );
  await page.screenshot({
    path: file,
    type: "jpeg",
    quality: 82,
    fullPage: true,
  });
  await page.close();
}

/** Runs `work` with everything it needs, and leaves with 1 when a check failed. */
export async function pictures(folder, work) {
  const out = join(root, "docs/evidence/phase-2", folder);
  mkdirSync(out, { recursive: true });
  const free = await oneAtATime();
  const server = await createServer({ root: frontend, logLevel: "error" });
  await server.listen();
  const origin = server.resolvedUrls.local[0].replace(/\/$/, "");
  const browser = await chromium.launch();
  let failed = 0;
  let count = 0;
  try {
    await work({
      browser,
      open: (size, theme, options) =>
        openApp(browser, origin, size, theme, options),
      /** A state of a mockup, as a picture. */
      async mockup(screen, state, size) {
        const page = await browser.newPage({ viewport: SIZES[size] });
        const address = pathToFileURL(
          join(root, `docs/design/screens/${screen}.html`),
        );
        await page.goto(`${address}#${state}`);
        await page.evaluate(() => document.fonts.ready);
        await page.waitForLoadState("networkidle");
        const data = await page.screenshot();
        await page.close();
        return data;
      },
      async check(name, page) {
        count++;
        try {
          await app.expectAccessible(page);
          console.log(`accessible: ${name}`);
        } catch (error) {
          failed++;
          console.log(`failed: ${name}\n${error.message}`);
        }
      },
      ok(name, right) {
        count++;
        if (!right) failed++;
        console.log(`${right ? "right" : "failed"}: ${name}`);
      },
      sheet: (name, list, columns, width) =>
        sheet(browser, join(out, name), list, columns, width),
    });
  } catch (error) {
    failed++;
    console.log(`failed: ${error.stack}`);
  } finally {
    await browser.close();
    await server.close();
    free();
  }
  console.log(`${count - failed} of ${count} checks passed`);
  process.exit(failed ? 1 : 0);
}
