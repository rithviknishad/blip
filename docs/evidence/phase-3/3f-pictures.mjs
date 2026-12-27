/**
 * `node docs/evidence/phase-3/3f-pictures.mjs`: side missions over the real map,
 * by day and by night, on a phone and on a desktop. The mock server chooses.
 * Everything else is the app, and the places come from its map.
 */
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = join(import.meta.dirname, "../../..");
const frontend = join(root, "frontend");
const pictures = join(import.meta.dirname, "img");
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

const PARCEL = "20000000-0000-4000-8000-000000000004";
const SIZES = {
  phone: { width: 390, height: 844 },
  desktop: { width: 1440, height: 900 },
};
const answer = (patch) =>
  JSON.stringify([
    {
      status: 200,
      body: {
        commands: [],
        reply: "The afternoon is yours.",
        question: null,
        options: [],
        mission_id: null,
        free_minutes: 60,
        ...patch,
      },
    },
  ]);
mkdirSync(pictures, { recursive: true });
const release = await oneAtATime();
const server = await createServer({
  root: frontend,
  logLevel: "error",
  server: { port: 0 },
});
await server.listen();
const origin = server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: "chromium" });

/** The flight is over, the map is drawn, and what rises has risen. */
async function still(page) {
  await page.waitForTimeout(1100);
  await page.waitForFunction(
    () => window.blipMap?.loaded() && !window.blipMap.isMoving(),
  );
  await page.waitForTimeout(500);
}

async function open(size, theme, local = "2026-12-28T15:00") {
  const context = await browser.newContext({
    viewport: SIZES[size],
    baseURL: origin,
    locale: "en-US",
    deviceScaleFactor: size === "phone" ? 2 : 1,
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.log(`uncaught: ${error.message}`));
  await app.setSampleTime(page, local);
  await app.standInSampleWorld(page);
  await page.addInitScript((value) => {
    localStorage.setItem("blip.map-theme", JSON.stringify(value));
  }, theme);
  await app.signIn(page, { project: { name: "mock" } });
  await page.locator(".mk-wrap").first().waitFor();
  await still(page);
  return page;
}
const ask = async (page, body) => {
  await page.evaluate(
    (list) => sessionStorage.setItem("blip.mock.ai.command", list),
    body,
  );
  await page
    .getByRole("textbox", { name: "Tell me what to do" })
    .fill("I have an hour free. What now?");
  await page.getByRole("button", { name: "Send" }).click();
  await page.locator(".mk-wrap", { hasText: "?" }).first().waitFor();
};
/** Those that the evidence shows. */
const KEPT = [
  "phone-day-offers",
  "phone-day-card",
  "phone-day-added",
  "phone-night-offers",
  "phone-voice",
  "phone-voice-card",
  "phone-settings",
  "phone-ai-off",
  "desktop-day-offers",
  "desktop-night-card",
];
const shoot = async (page, name) => {
  if (!KEPT.includes(name)) return;
  await still(page);
  await page.screenshot({
    path: join(pictures, `3f-${name}.jpg`),
    type: "jpeg",
    quality: 82,
  });
  console.log(`3f-${name}.jpg`);
};

for (const size of ["phone", "desktop"])
  for (const theme of ["day", "night"]) {
    const page = await open(size, theme);
    await ask(
      page,
      answer({
        reply: "Post the parcel, it has to go today.",
        ...(theme === "night" && { mission_id: PARCEL }),
      }),
    );
    await shoot(page, `${size}-${theme}-offers`);
    await page
      .getByRole("navigation", { name: "Side missions nearby" })
      .getByRole("button")
      .first()
      .evaluate((button) => button.click());
    await page.locator(".card").waitFor();
    await shoot(page, `${size}-${theme}-card`);
    if (theme === "day") {
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await page.getByText("On the map.", { exact: true }).waitFor();
      await shoot(page, `${size}-${theme}-added`);
    }
    await page.context().close();
  }

const talk = await open("phone", "night");
await talk.evaluate(
  ([list, words]) => {
    sessionStorage.setItem("blip.mock.ai.command", list);
    sessionStorage.setItem("blip.mock.voice", words);
  },
  [answer({}), JSON.stringify(["I have an hour free"])],
);
await talk.getByRole("button", { name: "Talk to Blip" }).click();
await talk.locator(".mk-wrap", { hasText: "?" }).first().waitFor();
await shoot(talk, "phone-voice");
await talk.locator(".mk-wrap", { hasText: "?" }).first().click();
await shoot(talk, "phone-voice-card");

const off = await open("phone", "sunset");
await off.goto("/settings");
await off.getByText("Offer side missions").scrollIntoViewIfNeeded();
await shoot(off, "phone-settings");
await off.getByRole("switch", { name: "Use AI" }).click();
await off.getByRole("button", { name: "Close" }).click();
await off.getByRole("button", { name: "Side missions nearby" }).click();
await off.locator(".mk-wrap", { hasText: "?" }).first().waitFor();
await shoot(off, "phone-ai-off");

await browser.close();
await server.close();
release();
process.exit(0);
