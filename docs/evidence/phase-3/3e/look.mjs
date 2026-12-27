/**
 * `node docs/evidence/phase-3/3e/look.mjs [width] [scene]`: every state of the map with
 * everything of Phase 3 on it, at four widths, by day and by night. Says which parts
 * cover each other. With a folder in $BLIP_SHOTS it writes a picture of each there, and
 * the sheets of the evidence from them. It needs `npm run build:mock` first.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = join(import.meta.dirname, "../../../..");
const frontend = join(root, "frontend");
const shots = process.env.BLIP_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const require = createRequire(join(frontend, "package.json"));
process.env.BLIP_FIXTURES = "1";
process.chdir(frontend);
const { webkit, chromium } = require("@playwright/test");
const { preview } = await import(
  pathToFileURL(join(frontend, "node_modules/vite/dist/node/index.js"))
);
const helper = (name) => import(join(frontend, "tests/helpers", name));
const app = await helper("app.ts");
const { covering } = await helper("cover.ts");
const { default: oneAtATime } = await helper("oneAtATime.ts");

const SIZES = {
  320: { width: 320, height: 568 },
  390: { width: 390, height: 844 },
  1024: { width: 1024, height: 768 },
  1440: { width: 1440, height: 900 },
};
const FERRY = "20000000-0000-4000-8000-000000000001";
const VIEWPOINT = "20000000-0000-4000-8000-000000000008";
const PARCEL = "20000000-0000-4000-8000-000000000004";
const STALL = "20000000-0000-4000-8000-000000000002";
/** Locked ground beside the sample world, and far away. */
const BESIDE = [76.8, 9.97];
const LONDON = [-0.12, 51.5];
const LONG_TITLE =
  "Post the parcel for the neighbour and ask about the one that never came";
const LONG =
  "Moved to ten o'clock, so that there is time for the ferry and a coffee.";

const release = await oneAtATime();
const server = await preview({
  root: frontend,
  mode: "mock",
  logLevel: "error",
  build: { outDir: "dist-mock" },
  preview: { port: 0 },
});
const origin = server.resolvedUrls.local[0];

const answer = (patch) => ({
  status: 200,
  body: {
    commands: [],
    reply: "",
    question: null,
    options: [],
    mission_id: null,
    ...patch,
  },
});
const queue = (page, ...bodies) =>
  page.evaluate(
    (list) => sessionStorage.setItem("blip.mock.ai.command", list),
    JSON.stringify(bodies.map(answer)),
  );
const say = async (page, text, ...bodies) => {
  await queue(page, ...bodies);
  await page.getByRole("textbox", { name: "Tell me what to do" }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
};
const talk = async (page, sentence, ...bodies) => {
  await queue(page, ...bodies);
  await page.evaluate(
    (words) => sessionStorage.setItem("blip.mock.voice", words),
    JSON.stringify(sentence ? [sentence] : []),
  );
  await page.getByRole("button", { name: "Talk to Blip" }).click();
};
const undo = (page) => page.getByRole("button", { name: "Undo" });
/** The room that an iPhone keeps for its clock and its own bar. */
const notched = (page) =>
  page.addInitScript(() => {
    const style = document.createElement("style");
    style.textContent =
      ":root { --safe-t: 47px !important; --safe-b: 34px !important }";
    new MutationObserver((_, all) => {
      if (!document.head) return;
      document.head.append(style);
      all.disconnect();
    }).observe(document, { childList: true, subtree: true });
  });
const go = (page, path) =>
  page.evaluate((to) => window.history.pushState(null, "", to), path);
const jump = async (page, center, zoom = 12) => {
  await page.waitForFunction(() => window.blipMap?.isStyleLoaded());
  await page.evaluate(
    (to) =>
      new Promise((resolve) => {
        window.blipMap.once("idle", () => resolve());
        window.blipMap.jumpTo(to);
        window.blipMap.triggerRepaint();
      }),
    { center, zoom },
  );
};
/** A notice with Undo, short or as long as titles get, and what Blip says about it. */
const notice = (text) => ({
  commands: [
    {
      name: "update_mission",
      args: {
        mission_id: PARCEL,
        estimate_minutes: 25,
        ...(text === LONG && { title: LONG_TITLE }),
      },
    },
  ],
  reply: text,
});
const start = async (page, id) => {
  await go(page, `/missions/${id}`);
  await page
    .locator(".card")
    .getByRole("button", { name: /^Start/ })
    .click();
  await page
    .getByText(/started/)
    .first()
    .waitFor();
  // A notice stays as long as a mouse rests on it. A finger doesn't.
  await page.mouse.move(150, 200);
};
const pill = (page) => page.getByRole("button", { name: /^Unlock/ });
/** After the notice of what came before: that one is worth more. */
const LONGER = { timeout: 15_000 };
const plan = {
  commands: [
    {
      name: "update_mission",
      args: { mission_id: STALL, window_start: "10:00", window_end: "14:00" },
    },
    {
      name: "update_mission",
      args: { mission_id: PARCEL, window_start: "15:00", window_end: "16:00" },
    },
  ],
  reply: "The day starts an hour later.",
};
const freeTime = { free_minutes: 60, reply: "The afternoon is yours." };
/** With the ferry gone, the afternoon is free. */
const atThree = async (page) => {
  await app.setSampleTime(page, "2026-12-28T15:00");
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
};
const offers = async (page) => {
  await atThree(page);
  await say(page, "I have an hour free", freeTime);
  await page.locator(".mk-wrap", { hasText: "?" }).first().waitFor();
};
const openOffer = async (page) => {
  await page
    .getByRole("navigation", { name: "Side missions nearby" })
    .getByRole("button")
    .first()
    .evaluate((button) => button.click());
  await page.locator(".card").waitFor();
};

/** What to do, and then every part is looked at. A new page for each. */
const SCENES = {
  map: async () => {},
  notice: (page) => say(page, "Move it", notice("Moved to ten.")),
  "notice-long": (page) => say(page, "Move it", notice(LONG)),
  pill: async (page) => {
    await jump(page, LONDON);
    await pill(page).waitFor();
  },
  "pill-notice": async (page) => {
    await jump(page, LONDON);
    await pill(page).waitFor();
    await say(page, "Move it", notice(LONG));
  },
  "pill-failed": async (page) => {
    await page.evaluate(() =>
      sessionStorage.setItem(
        "blip.mock.area",
        JSON.stringify([{ body: { state: "failed", error: "no_space" } }]),
      ),
    );
    await jump(page, LONDON);
    await pill(page).click();
    await page.getByText(/didn't unlock/).waitFor({ timeout: 15000 });
  },
  "pill-arrow": async (page) => {
    await start(page, FERRY);
    await go(page, "/");
    await jump(page, BESIDE);
    await pill(page).waitFor(LONGER);
    await page.locator(".edge").waitFor();
  },
  started: async (page) => {
    await start(page, FERRY);
    await go(page, "/");
  },
  card: async (page) => {
    await go(page, `/missions/${VIEWPOINT}`);
    await page.locator(".card").waitFor();
  },
  "card-notice": (page) => start(page, FERRY),
  "card-done": async (page) => {
    await go(page, `/missions/${FERRY}`);
    await page.locator(".card").getByRole("button", { name: /^Done/ }).click();
    await page.getByText(/^Unlocked/).waitFor();
    await page.locator(".banner-clip").waitFor({ state: "hidden" });
  },
  offers,
  "offer-card": async (page) => {
    await offers(page);
    await openOffer(page);
  },
  "offer-notice": async (page) => {
    await offers(page);
    await openOffer(page);
    await say(page, "Move it", notice("Moved to ten."));
  },
  "offer-then-objective": async (page) => {
    await offers(page);
    await openOffer(page);
    await page.locator("a.obj-tag").click();
  },
  "card-then-offer": async (page) => {
    await offers(page);
    await go(page, `/missions/${VIEWPOINT}`);
    await page.locator(".card").waitFor();
    await openOffer(page);
  },
  plan: async (page) => {
    await say(page, "Move everything", plan);
    await page.locator(".replan").waitFor();
  },
  "plan-over-card": async (page) => {
    await go(page, `/missions/${VIEWPOINT}`);
    await page.locator(".card").waitFor();
    await say(page, "Move everything", plan);
    await page.locator(".replan").waitFor();
  },
  "plan-over-offer": async (page) => {
    await offers(page);
    await openOffer(page);
    await say(page, "Move everything", plan);
    await page.locator(".replan").waitFor();
  },
  "plan-notice": async (page) => {
    await say(page, "Move it", notice(LONG));
    await undo(page).waitFor();
    await say(page, "Move everything", plan);
    await page.locator(".replan").waitFor();
  },
  question: async (page) => {
    await say(page, "Go there", {
      question: "Which gallery do you mean?",
      options: ["Harbour gallery", "The new one in the old town", "Another"],
    });
    await page.locator(".tries").waitFor();
  },
  "question-notice": async (page) => {
    await say(page, "Move it", notice(LONG));
    await undo(page).waitFor();
    await say(page, "Go there", {
      question: "Which gallery do you mean?",
      options: ["Harbour gallery", "The new one in the old town", "Another"],
    });
    await page.locator(".tries").waitFor();
  },
  "question-pill": async (page) => {
    await jump(page, LONDON);
    await pill(page).waitFor();
    await say(page, "Go there", {
      question: "Which gallery do you mean?",
      options: ["Harbour gallery", "The new one in the old town", "Another"],
    });
    await page.locator(".tries").waitFor();
  },
  typing: async (page) => {
    await page.getByRole("textbox", { name: "Tell me what to do" }).focus();
    await page.locator(".tries").waitFor();
  },
  "typing-pill": async (page) => {
    await jump(page, LONDON);
    await pill(page).waitFor();
    await page.getByRole("textbox", { name: "Tell me what to do" }).focus();
    await page.locator(".tries").waitFor();
  },
  offline: async (page) => {
    await page.context().setOffline(true);
    await page.getByText("Offline.").first().waitFor();
  },
  "offline-pill": async (page) => {
    await jump(page, LONDON);
    await pill(page).waitFor();
    await page.context().setOffline(true);
    await page.getByText("Unlocking needs a connection").waitFor();
  },
  "offline-notice": async (page) => {
    await go(page, `/missions/${VIEWPOINT}`);
    const skip = page.locator(".card").getByRole("button", { name: "Skip" });
    await skip.waitFor();
    await page.context().setOffline(true);
    await page.getByText("Offline.").first().waitFor();
    await skip.click();
    await go(page, "/");
    await undo(page).waitFor();
  },
  "ai-off": async (page) => {
    await page.evaluate(() => localStorage.setItem("blip.ai-on", "false"));
    await page.reload();
    await page.getByText("Add by form").waitFor();
  },
  "ai-off-notice": async (page) => {
    await page.evaluate(() => localStorage.setItem("blip.ai-on", "false"));
    await page.reload();
    await page.getByText("Add by form").waitFor();
    await go(page, `/missions/${VIEWPOINT}`);
    await page.locator(".card").getByRole("button", { name: "Skip" }).click();
    await go(page, "/");
  },
  "ai-off-pill": async (page) => {
    await page.evaluate(() => localStorage.setItem("blip.ai-on", "false"));
    await page.reload();
    await page.getByText("Add by form").waitFor();
    await jump(page, LONDON);
    await pill(page).waitFor();
  },
  voice: (page) => talk(page, null),
  "voice-pill": async (page) => {
    await jump(page, LONDON);
    await pill(page).waitFor();
    await talk(page, null);
    await page.locator(".voice").waitFor();
  },
  "voice-notice": async (page) => {
    await talk(page, "Move the parcel please", notice(LONG));
    await undo(page).waitFor();
  },
  "voice-card": async (page) => {
    await talk(page, "What now", { reply: LONG, mission_id: VIEWPOINT });
    await page.locator(".card").waitFor();
  },
  "voice-offers": async (page) => {
    await atThree(page);
    await talk(page, "I have an hour free", freeTime);
    await page.locator(".mk-wrap", { hasText: "?" }).first().waitFor();
  },
  "voice-plan": async (page) => {
    await talk(page, "Move everything", plan);
    await page.locator(".replan").waitFor();
  },
  "voice-question": async (page) => {
    await talk(page, "Go there please", {
      question: "Which gallery do you mean?",
      options: ["Harbour gallery", "The new one in the old town", "Another"],
    });
    await page.getByRole("button", { name: "Another" }).waitFor();
  },
  "voice-after-offer-card": async (page) => {
    await offers(page);
    await openOffer(page);
    await talk(page, null);
    await page.locator(".voice").waitFor();
  },
  "voice-silent": async (page) => {
    await talk(page, null);
    await page
      .getByRole("button", { name: "Try again" })
      .waitFor({ timeout: 12000 });
  },
  "sheet-list": async (page) => {
    await go(page, "/missions");
    await page.locator(".sheet, .board").first().waitFor();
  },
  "sheet-notice": async (page) => {
    await say(page, "Move it", notice(LONG));
    await undo(page).waitFor();
    await go(page, "/settings");
    await page.locator(".sheet").waitFor();
  },
  "sheet-form-after-offer": async (page) => {
    await offers(page);
    await openOffer(page);
    await go(page, "/missions/new");
    await page.locator(".sheet").waitFor();
  },
  "sheet-pill": async (page) => {
    await jump(page, LONDON);
    await pill(page).waitFor();
    await go(page, "/settings");
    await page.locator(".sheet").waitFor();
  },
  "sheet-arrow": async (page) => {
    await start(page, FERRY);
    await go(page, "/settings");
    await jump(page, BESIDE);
    await page.locator(".sheet").waitFor();
  },
  /** The arrow at the top, at the bottom, and beside the card. */
  "arrow-top": async (page) => {
    await offers(page);
    await start(page, VIEWPOINT);
    await go(page, "/");
    await jump(page, [76.24, 9.92], 14.5);
    await say(page, "Move it", notice(LONG));
    await undo(page).waitFor();
  },
  "arrow-bottom": async (page) => {
    await start(page, FERRY);
    await go(page, "/");
    await jump(page, [76.273, 10.03], 14.5);
    await say(page, "Move it", notice(LONG));
    await undo(page).waitFor();
  },
  "arrow-bottom-ai-off": async (page) => {
    await start(page, FERRY);
    await go(page, "/");
    await page.evaluate(() => localStorage.setItem("blip.ai-on", "false"));
    await page.reload();
    await page.getByText("Add by form").waitFor();
    await jump(page, [76.273, 10.03], 14.5);
  },
  "arrow-card": async (page) => {
    await start(page, FERRY);
    await go(page, `/missions/${VIEWPOINT}`);
    await page.getByText("Find the harbour viewpoint").first().waitFor();
    await page.waitForTimeout(1200);
    await jump(page, [76.2, 9.985], 14);
  },
  picking: async (page) => {
    await go(page, "/places/new");
    await page.getByRole("button", { name: "Drop a pin" }).click();
    await page.getByRole("button", { name: "Use this spot" }).waitFor();
  },
  "picking-notice": async (page) => {
    await say(page, "Move it", notice(LONG));
    await undo(page).waitFor();
    await go(page, "/places/new");
    await page.getByRole("button", { name: "Drop a pin" }).click();
    await page.getByRole("button", { name: "Use this spot" }).waitFor();
  },
  /** An iPhone with its own bar over the bottom of the page. */
  "safe-card-notice": (page) => start(page, FERRY),
  "safe-notice": async (page) => {
    await say(page, "Move it", notice(LONG));
    await undo(page).waitFor();
  },
  "safe-voice-notice": async (page) => {
    await talk(page, "Move the parcel please", notice(LONG));
    await undo(page).waitFor();
  },
  "safe-sheet": async (page) => {
    await say(page, "Move it", notice(LONG));
    await undo(page).waitFor();
    await go(page, "/missions");
  },
  "arrow-notice": async (page) => {
    await start(page, FERRY);
    await go(page, "/");
    await jump(page, [76.29, 10.02], 14.5);
    await say(page, "Move it", notice(LONG));
    await undo(page).waitFor();
  },
};

const only = process.argv[2];
const scene = process.argv[3];
const bad = [];
async function run(width) {
  const phone = width < 1024;
  const browser = phone
    ? await webkit.launch()
    : await chromium.launch({ channel: "chromium" });
  for (const theme of process.env.LOOKS?.split(",") ?? ["day", "night"])
    for (const [name, act] of Object.entries(SCENES)) {
      if (scene && !scene.split(",").includes(name)) continue;
      const isSafe = name.startsWith("safe-");
      if (isSafe && width !== 390) continue;
      const context = await browser.newContext({
        viewport: SIZES[width],
        baseURL: origin,
        locale: "en-US",
        serviceWorkers: "block",
        ...(phone && { hasTouch: true, isMobile: true, deviceScaleFactor: 2 }),
      });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      page.on("pageerror", (error) =>
        console.log(`uncaught: ${error.message}`),
      );
      const where = `${width}-${theme}-${name}`;
      try {
        await app.setSampleTime(page);
        await app.standInSampleWorld(page);
        await page.addInitScript((value) => {
          localStorage.setItem("blip.map-theme", JSON.stringify(value));
        }, theme);
        if (isSafe) await notched(page);
        await app.signIn(page, { project: { name: "mock" } });
        await page.locator(".mk-wrap").first().waitFor();
        await act(page);
        await page.waitForTimeout(900);
        const found = await covering(page);
        if (found.length) bad.push(`${where}: ${found.join("; ")}`);
      } catch (error) {
        bad.push(`${where}: FAILED ${String(error).split("\n")[0]}`);
      }
      if (shots)
        await page.screenshot({
          path: join(shots, `${where}.jpg`),
          type: "jpeg",
          quality: 80,
          scale: "css",
        });
      await context.close();
    }
  await browser.close();
}
await Promise.all(
  Object.keys(SIZES)
    .filter((width) => !only || only.split(",").includes(width))
    .map((width) => run(Number(width))),
);
server.httpServer.close();

/** The pictures of the evidence: some scenes beside each other. */
const SHEETS = {
  phone: [
    390,
    "day",
    260,
    "pill,notice-long,question-notice,card-notice,offer-card,plan-over-offer,voice-card,voice-notice,offline-notice,arrow-bottom-ai-off,sheet-notice,safe-card-notice",
  ],
  small: [
    320,
    "night",
    220,
    "pill,notice-long,question-notice,card-notice,offer-card,plan-over-offer,voice-card,voice-notice,offline-notice,arrow-card,sheet-notice,picking-notice",
  ],
  "desktop-1024": [
    1024,
    "day",
    400,
    "pill-notice,question-notice,offer-card,plan-over-offer,voice-notice,arrow-card",
  ],
  "desktop-1440": [
    1440,
    "night",
    560,
    "pill,arrow-notice,voice-card,sheet-notice",
  ],
};
if (shots && !only) {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1660, height: 100 },
  });
  for (const [name, [width, look, wide, scenes]] of Object.entries(SHEETS)) {
    const figures = scenes.split(",").map((scene) => {
      const file = readFileSync(join(shots, `${width}-${look}-${scene}.jpg`));
      const picture = `data:image/jpeg;base64,${file.toString("base64")}`;
      return `<figure><img width="${wide}" src="${picture}"><figcaption>${scene}</figcaption></figure>`;
    });
    await page.setContent(
      `<style>body{margin:8px;display:flex;flex-wrap:wrap;gap:10px;font:13px system-ui;color:#444}figure{margin:0}</style>${figures.join("")}`,
    );
    await page.waitForFunction(() =>
      [...document.images].every((image) => image.complete),
    );
    await page.screenshot({
      path: join(root, `docs/evidence/phase-3/img/3e-${name}.jpg`),
      fullPage: true,
      type: "jpeg",
      quality: 80,
    });
  }
  await browser.close();
}
release();
const scenes = scene ? scene.split(",").length : Object.keys(SCENES).length;
console.log(`${scenes} scenes, ${bad.length} with something to look at`);
console.log(bad.sort().join("\n"));
process.exit(bad.length ? 1 : 0);
