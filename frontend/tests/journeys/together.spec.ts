import {
  devices,
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import type { Map as MapLibreMap } from "maplibre-gl";

import { SOUNDS, type SoundName } from "../../src/sound/sounds";
import {
  expectAccessible,
  mapPixels,
  markers,
  quietConsole,
  setSampleTime,
  signIn,
  standInSampleWorld,
} from "../helpers/app";
import { covering } from "../helpers/cover";

declare global {
  interface Window {
    /** Only in the build with the mock server. */
    blipMap: MapLibreMap;
    /** The first pitch of each sound that went to the speaker. */
    pitches: number[];
    buzzes: number[][];
    /** Where the page was told that I am. */
    toldSpot: string;
  }
}

const FERRY = "Catch the ferry";
const VIEWPOINT = "Find the harbour viewpoint";
const VIEWPOINT_ID = "20000000-0000-4000-8000-000000000008";
const POST_OFFICE = "10000000-0000-4000-8000-000000000004";
const JETTY = { latitude: 9.98388, longitude: 76.27284 };
/** Locked ground with a map file for the tests: a valley, and nobody's mission. */
const VALLEY: [number, number] = [10.72, 46.68];
/** `--route` in tokens.css. The line has at least so many pixels. Without it there are none. */
const ROUTE = "#ff6b5e";
const LINE = 300;

/**
 * Closes the voice panel, or finds it closed: it goes by itself when nobody has said
 * anything for 8 seconds, and a slow machine needs that long to look at the screen.
 */
async function closePanel(panel: Locator) {
  await expect(async () => {
    if (await panel.isVisible())
      await panel
        .getByRole("button", { name: "Close" })
        .click({ timeout: 2_000 });
    await expect(panel).toBeHidden({ timeout: 2_000 });
  }).toPass();
}

/* What is heard ---------------------------------------------------------- */

const PITCHES = new Map(
  Object.entries(SOUNDS).map(([name, { notes }]) => [
    notes[0]!.from ?? notes[0]!.hz,
    name as SoundName,
  ]),
);

/**
 * Writes down each sound and each buzz. Safari's engine may have no sound card where
 * the tests run, so there its context says that it runs.
 */
async function listen(page: Page, { alwaysRuns }: { alwaysRuns: boolean }) {
  await page.addInitScript((runs) => {
    window.pitches = [];
    window.buzzes = [];
    if (runs)
      Object.defineProperty(AudioContext.prototype, "state", {
        get: () => "running",
      });
    let isNew = false;
    const { createBiquadFilter } = AudioContext.prototype;
    AudioContext.prototype.createBiquadFilter = function () {
      isNew = true;
      return createBiquadFilter.call(this);
    };
    const { setValueAtTime } = AudioParam.prototype;
    AudioParam.prototype.setValueAtTime = function (value, at) {
      if (isNew && value > 20) {
        window.pitches.push(Math.round(value));
        isNew = false;
      }
      return setValueAtTime.call(this, value, at);
    };
    navigator.vibrate &&= (pattern) => {
      window.buzzes.push([pattern].flat() as number[]);
      return true;
    };
  }, alwaysRuns);
}
const heard = async (page: Page) =>
  (await page.evaluate(() => window.pitches)).map((hz) => PITCHES.get(hz));

/* What is said and done --------------------------------------------------- */

const bar = (page: Page) =>
  page.getByRole("textbox", { name: "Tell me what to do" });
const card = (page: Page, title: string) =>
  page.getByRole("region", { name: title });
/** The one notice that can be seen. Older ones wait behind it. */
const notice = (page: Page, text?: string) =>
  page.locator("[data-sonner-toast][data-front=true]", { hasText: text });
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;

const answer = (patch: object) => ({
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
const create = (title: string) => ({
  name: "create_mission",
  args: {
    ref: "new-1",
    title,
    kind: "chore",
    place_id: POST_OFFICE,
    starts_on: "2026-12-28",
  },
});
/** The next answers of the director. */
const queue = (page: Page, ...patches: object[]) =>
  page.evaluate(
    (list) => sessionStorage.setItem("blip.mock.ai.command", list),
    JSON.stringify(patches.map(answer)),
  );
async function say(page: Page, text: string, patch: object) {
  await queue(page, patch);
  await bar(page).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

const go = (page: Page, path: string) =>
  page.evaluate((to) => window.history.pushState(null, "", to), path);
/** The app reads the clock again when it becomes visible. */
async function atTime(page: Page, local: string) {
  await setSampleTime(page, local);
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
}

async function openList(page: Page) {
  if (isPhone(page))
    await page.getByRole("link", { name: "All missions" }).click();
}
/** The way to a card that a user goes. On the real API the IDs are others. */
async function openCard(page: Page, title: string) {
  await openList(page);
  await page
    .getByRole("listitem")
    .getByRole("link", { name: new RegExp(`^${title}`) })
    .first()
    .click();
}
const level = (page: Page) => page.getByRole("button", { name: /^Level \d/ });

/** Stands still at the jetty for half a minute, by the clock of the page. */
async function standAtJetty(page: Page, from: string) {
  const start = new Date(`${from}:00+05:30`).getTime();
  for (let i = 0; i <= 10; i++) {
    await page.clock.setFixedTime(start + i * 3_000);
    const spot = { ...JETTY, latitude: JETTY.latitude + i / 1e6 };
    await page.context().setGeolocation({ ...spot, accuracy: 10 });
    await page.waitForFunction(
      (told) => window.toldSpot === told,
      spot.latitude.toFixed(6),
    );
  }
}

/* The journeys ------------------------------------------------------------ */

test("everything together: a day with all of its parts", async ({
  page,
}, info: TestInfo) => {
  test.setTimeout(process.env.CI ? 240_000 : 90_000);
  page.setDefaultTimeout(process.env.CI ? 40_000 : 15_000);
  // With the fake AI, no cut of the map and no microphone, `real` goes less far.
  const real = info.project.name === "real";
  const quiet = quietConsole(page, [
    /Failed to load resource/, // offline, and on `real` the brief of the fake AI
    /Fetch API cannot load|FetchEvent\.respondWith received an error/,
  ]);
  await page
    .context()
    .route("https://www.google.com/**", (route) => route.abort());
  // The browser stamps a position with the real time, and this page lives in another.
  await page.addInitScript(() => {
    const { watchPosition } = Geolocation.prototype;
    Geolocation.prototype.watchPosition = function (found, ...rest) {
      return watchPosition.call(
        this,
        ({ coords }) => {
          found({ coords, timestamp: Date.now() } as GeolocationPosition);
          window.toldSpot = coords.latitude.toFixed(6);
        },
        ...rest,
      );
    };
  });
  await listen(page, { alwaysRuns: info.project.name !== "desktop" });
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info, "together");
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  const before = await markers(page).count();
  const sounds: SoundName[] = [];
  const expectSound = async (name: SoundName) => {
    sounds.push(name);
    await expect.poll(() => heard(page)).toEqual(sounds);
  };
  // What comes in may pass over something on its way.
  const expectClear = () =>
    expect
      .poll(() => covering(page), { message: "parts that cover each other" })
      .toEqual([]);

  if (!real)
    await test.step("1. an area is unlocked, before anything else has to be said", async () => {
      await page.evaluate(
        (center) => window.blipMap.jumpTo({ center, zoom: 12 }),
        VALLEY,
      );
      expect(await heard(page)).toEqual([]);
      await page.getByRole("button", { name: "Unlock this area" }).click();
      await expect(page.getByText("Unlocking", { exact: true })).toBeVisible();
      await expectClear();
      await expect(page.getByText(/ unlocked$/)).toBeVisible({
        timeout: 15_000,
      });
      await expectSound("area");
      await page.getByRole("button", { name: "Go to me" }).click();
    });

  await test.step("2. a mission by sentence", async () => {
    expect(await heard(page)).toEqual(sounds);
    if (real) {
      await go(page, "/missions/new");
      await page.getByLabel("What", { exact: true }).fill("Post the letters");
      await page.getByRole("combobox", { name: "Where" }).click();
      await page.getByRole("option", { name: "Old town post office" }).click();
      await page.getByRole("button", { name: "Save mission" }).click();
      await expect(notice(page, "Post the letters saved")).toBeVisible();
      await go(page, "/");
    } else {
      await say(page, "Post the letters today", {
        commands: [create("Post the letters")],
        reply: "The letters go today.",
      });
      await expect(notice(page, "On the map.")).toBeVisible();
      await expect(page.locator("p.brief")).toContainText("The letters");
    }
    await expect.poll(() => markers(page).count()).toBe(before + 1);
    await expectSound("added");
    await expectClear();
  });

  await test.step("3. start the ferry, with the way along the streets", async () => {
    await openCard(page, FERRY);
    await card(page, FERRY)
      .getByRole("button", { name: /^Start/ })
      .click();
    await expect(notice(page, `${FERRY} started`)).toBeVisible();
    await expectSound("started");
    await expectClear();
    await go(page, "/");
    // Along the streets it is longer than the 1.2 km through the air.
    await expect(page.locator(".wp, .edge").first()).toHaveText("1.6 km");
    await expect.poll(() => mapPixels(page, ROUTE)).toBeGreaterThan(LINE);
  });

  await test.step("4. arrive: the card opens by itself", async () => {
    await standAtJetty(page, "2026-12-28T06:30");
    await expect(card(page, FERRY)).toContainText("you're here");
    await expectClear();
  });

  await test.step("5. done: the banner, and the next one unlocks", async () => {
    await atTime(page, "2026-12-28T06:41");
    await card(page, FERRY).getByRole("button", { name: /^Done/ }).click();
    await expect(page.locator(".banner")).toContainText(FERRY);
    await expect(notice(page, "Unlocked: Open the market stall")).toBeVisible();
    await expectSound("complete");
    await expect(page.locator(".banner-clip")).toBeHidden({ timeout: 3000 });
    await expectClear();
    await go(page, "/");
  });

  await test.step("6. the points rise", async () => {
    await openList(page);
    await expect(level(page)).toHaveAccessibleName(/ 30 of 100 points/);
    await expectClear();
    await go(page, "/");
  });

  await test.step("7. done without a connection, and it arrives", async () => {
    await page.context().setOffline(true);
    await expect(page.getByText("Offline.").first()).toBeVisible();
    await openCard(page, VIEWPOINT);
    await card(page, VIEWPOINT).getByRole("button", { name: "Done" }).click();
    await expect(page.locator(".banner")).toContainText(VIEWPOINT);
    await expectSound("complete");
    await go(page, "/");
    await expect(page.getByText(/1 change will be sent\./)).toBeVisible();
    await expectClear();
    await openList(page);
    await expect(level(page)).toHaveAccessibleName(/ 50 of 100 points/);
    await go(page, "/");
    await page.context().setOffline(false);
    await expect(page.getByText(/change will be sent\./)).toBeHidden();
    await expect(page.getByText("Offline.")).toBeHidden();
  });

  if (!real) {
    await test.step("8. a free hour, and a side mission is added", async () => {
      await atTime(page, "2026-12-28T15:00");
      await standInSampleWorld(page);
      await say(page, "I have an hour free", {
        reply: "The afternoon is yours.",
        free_minutes: 60,
      });
      const ideas = markers(page).filter({ hasText: "?" });
      await expect(ideas).toHaveCount(3);
      await page
        .getByRole("navigation", { name: "Side missions nearby" })
        .getByRole("button")
        .first()
        .focus();
      await page.keyboard.press("Enter");
      await expectClear();
      await page.getByRole("button", { name: "Add", exact: true }).click();
      await expect(notice(page, "On the map.")).toBeVisible();
      await expect(ideas).toHaveCount(2);
      await expectSound("added");
    });

    await test.step("9. spoken: it lands on the map, and only Blip is heard", async () => {
      await queue(page, {
        commands: [create("Buy stamps")],
        reply: "Stamps, at the post office.",
      });
      await page.evaluate(() =>
        sessionStorage.setItem(
          "blip.mock.voice",
          JSON.stringify(["Buy stamps at the post office"]),
        ),
      );
      const count = await markers(page).count();
      await page.getByRole("button", { name: "Talk to Blip" }).click();
      const panel = page.getByRole("region", { name: "Talk to Blip" });
      await expect(panel).toContainText("Stamps, at the post office.");
      await expect(notice(page, "On the map.")).toBeVisible();
      await expect(markers(page)).toHaveCount(count + 1);
      await expect(bar(page)).toBeHidden();
      await expectClear();
      expect(await heard(page)).toEqual(sounds);

      await notice(page).getByRole("button", { name: "Undo" }).click();
      await expect(notice(page, "Undone")).toBeVisible();
      await expect(markers(page)).toHaveCount(count);
      await closePanel(panel);
      await expect(bar(page)).toBeVisible();
    });
  }

  await test.step("10. nothing was heard twice, and the page is sound", async () => {
    expect(await heard(page)).toEqual(sounds);
    await expectAccessible(page);
  });
  quiet();
});

/** These need answers of Blip that only the mock server gives. */
const MOCK = { tag: "@mock" };

/** What stands where, when several parts have something to say. */
test.describe("no two parts cover each other", MOCK, () => {
  const PHONES = [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
  ];
  const DESKS = [
    { width: 1024, height: 768 },
    { width: 1440, height: 900 },
  ];
  const LONDON: [number, number] = [-0.12, 51.5];
  const LONG_TITLE =
    "Post the parcel for the neighbour and ask about the one that never came";
  const PARCEL_ID = "20000000-0000-4000-8000-000000000004";
  const STALL_ID = "20000000-0000-4000-8000-000000000002";
  const update = (mission_id: string, args: object) => ({
    name: "update_mission",
    args: { mission_id, ...args },
  });
  /** A notice of several lines, and as much from Blip at the top. */
  const LONG_NOTICE = {
    commands: [update(PARCEL_ID, { title: LONG_TITLE })],
    reply: "Moved to ten, so that there is time for the ferry and a coffee.",
  };
  const PLAN = {
    commands: [
      update(STALL_ID, { window_start: "10:00", window_end: "14:00" }),
      update(PARCEL_ID, { window_start: "15:00", window_end: "16:00" }),
    ],
    reply: "An hour later.",
  };
  const QUESTION = {
    question: "Which gallery do you mean?",
    options: ["Harbour gallery", "The new one in the old town", "Another"],
  };
  const jump = (page: Page, center: [number, number], zoom = 12) =>
    page.evaluate((to) => window.blipMap.jumpTo(to), { center, zoom });
  const pill = (page: Page) => page.getByRole("button", { name: /^Unlock / });

  for (const [index, which] of ["narrow", "wide"].entries())
    test(`on a ${which} screen`, async ({ page }, info) => {
      const isWide = info.project.name === "desktop";
      const size = (isWide ? DESKS : PHONES)[index]!;
      test.setTimeout(process.env.CI ? 240_000 : 60_000);
      await page.setViewportSize(size);
      // An iPhone keeps room for its clock and for its own bar.
      if (size.width === 390)
        await page.addInitScript(() =>
          document.addEventListener("DOMContentLoaded", () => {
            const { style } = document.documentElement;
            style.setProperty("--safe-t", "47px");
            style.setProperty("--safe-b", "34px");
          }),
        );
      await setSampleTime(page, "2026-12-28T15:00");
      await standInSampleWorld(page);
      await signIn(page, info);
      await expect(markers(page).first()).toBeVisible();
      const expectClear = (state: string) =>
        expect.poll(() => covering(page), { message: state }).toEqual([]);

      await jump(page, LONDON);
      await expect(pill(page)).toBeVisible();
      await expectClear("the pill");

      await say(page, "Move it", LONG_NOTICE);
      await expect(notice(page, LONG_TITLE)).toBeVisible();
      await expect(pill(page)).toBeHidden();
      await expectClear("a notice comes before the pill");

      await say(page, "To the gallery", QUESTION);
      await expect(page.locator(".tries")).toBeVisible();
      await expectClear("a question and a notice");

      await say(page, "What now?", {
        reply: "The viewpoint is free now.",
        mission_id: VIEWPOINT_ID,
      });
      await expect(card(page, VIEWPOINT)).toBeVisible();
      await expectClear("a card and a notice");

      await card(page, VIEWPOINT)
        .getByRole("button", { name: "Start" })
        .click();
      await expect(notice(page, `${VIEWPOINT} started`)).toBeVisible();
      await jump(page, [76.35, 9.97], 13);
      await expectClear("a card, a notice, and the arrow beside them");

      await go(page, "/settings");
      await expect(page.locator(".sheet")).toBeVisible();
      await expectClear("a sheet and a notice");
      await go(page, "/");

      await say(page, "I have an hour free", { free_minutes: 60 });
      await page
        .getByRole("navigation", { name: "Side missions nearby" })
        .getByRole("button")
        .first()
        .focus();
      await page.keyboard.press("Enter");
      await expect(page.locator(".card")).toBeVisible();
      await expectClear("the card of an offer, and many words of Blip");

      await say(page, "Move everything", PLAN);
      const plan = page.getByRole("region", { name: "Change 2 missions?" });
      await expect(plan).toBeVisible();
      await expect(page.locator(".card:visible")).toHaveCount(1);
      // Blip waits for my yes, and does not think.
      await expect(page.getByText("Thinking…")).toBeHidden();
      await expectClear("a plan comes before the card of an offer");
      await plan.getByRole("button", { name: "Change them" }).click();
      await expect(notice(page, "Done")).toBeVisible();

      await queue(page, LONG_NOTICE);
      await page.evaluate(() =>
        sessionStorage.setItem("blip.mock.voice", '["Move the parcel"]'),
      );
      await page.getByRole("button", { name: "Talk to Blip" }).click();
      const panel = page.getByRole("region", { name: "Talk to Blip" });
      await expect(panel).toContainText("Moved to ten");
      await expect(bar(page)).toBeHidden();
      await expect(page.locator(".card:visible")).toHaveCount(isWide ? 1 : 0);
      await expectClear("the voice panel and a notice");
      await closePanel(panel);

      await page.context().setOffline(true);
      await expect(page.getByText("Offline.").first()).toBeVisible();
      await go(page, `/missions/${PARCEL_ID}`);
      await page.getByRole("button", { name: "Skip" }).click();
      await go(page, "/");
      await jump(page, [76.273, 10.03], 14.5);
      await expect(page.getByText(/1 change will be sent\./)).toBeVisible();
      await expectClear("no connection, a notice, and the arrow over them");
    });
});

/* Sound and vibration ------------------------------------------------------ */

const FAILED = [{ status: 500, body: { errors: [{ msg: "No." }] } }];
/** Two things that are heard: a mission is added, and Blip can't be asked. */
async function makeNoise(page: Page) {
  await say(page, "Post the letters", { commands: [create("Post it")] });
  await expect(notice(page, "On the map.")).toBeVisible();
  await page.evaluate(
    (list) => sessionStorage.setItem("blip.mock.ai.command", list),
    JSON.stringify(FAILED),
  );
  await bar(page).fill("And another one");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(notice(page, "That didn't go through.")).toBeVisible();
}
const toggle = (page: Page, name: string) =>
  page.getByRole("switch", { name, exact: true });

test("off means off, also after a reload", MOCK, async ({ page }, info) => {
  await listen(page, { alwaysRuns: info.project.name === "iphone" });
  await setSampleTime(page);
  await signIn(page, info);
  await makeNoise(page);
  await expect.poll(() => heard(page)).toEqual(["added", "wrong"]);

  await go(page, "/settings");
  await expect(toggle(page, "Sound")).toBeChecked();
  // An iPhone can't, and a desk doesn't move. Nothing is said about it.
  await expect(page.getByText("Vibration")).toHaveCount(0);
  await toggle(page, "Sound").click();
  await expect(toggle(page, "Sound")).not.toBeChecked();
  await expectAccessible(page);
  await go(page, "/");
  await makeNoise(page);
  expect(await heard(page)).toEqual(["added", "wrong"]);

  await page.reload();
  await makeNoise(page);
  expect(await heard(page)).toEqual([]);

  // Switched on again, it says what it does.
  await go(page, "/settings");
  await expect(toggle(page, "Sound")).not.toBeChecked();
  await toggle(page, "Sound").click();
  await expect.poll(() => heard(page)).toEqual(["added"]);
});

// Safari can't, so this runs in Chromium on both projects.
test(
  "a phone that can vibrate has a switch for it",
  MOCK,
  async ({ playwright, baseURL }, info) => {
    const browser = await playwright.chromium.launch({ channel: "chromium" });
    const context = await browser.newContext({
      ...devices["Pixel 7"],
      baseURL,
    });
    const page = await context.newPage();
    const felt = () => page.evaluate(() => window.buzzes);
    await listen(page, { alwaysRuns: false });
    await setSampleTime(page);
    await signIn(page, info);
    await makeNoise(page);
    const both = [SOUNDS.added.buzz, SOUNDS.wrong.buzz];
    await expect.poll(felt).toEqual(both);

    await go(page, "/settings");
    await toggle(page, "Vibration").click();
    await page.reload();
    await expect(toggle(page, "Vibration")).not.toBeChecked();
    await expect(toggle(page, "Sound")).toBeChecked();
    await go(page, "/");
    await makeNoise(page);
    await expect.poll(() => heard(page)).toEqual(["added", "wrong"]);
    expect(await felt()).toEqual([]);
    await browser.close();
  },
);

test("the five sounds are short, quiet and soft", MOCK, async ({ page }) => {
  interface Measured {
    name: SoundName;
    ms: number;
    peak: number;
    first: number;
    last: number;
    step: number;
    high: number;
  }
  await page.goto("/tests/pages/sounds.html");
  await page.waitForFunction(() => "sounds" in window);
  const all = await page.evaluate(() =>
    (
      window as unknown as { sounds: { measure: () => Promise<Measured[]> } }
    ).sounds.measure(),
  );
  expect(all.map(({ name }) => name)).toEqual(Object.keys(SOUNDS));
  for (const { name, ms, peak, first, last, step, high } of all) {
    expect(ms, `${name}: milliseconds`).toBeLessThan(
      name === "complete" ? 1200 : 600,
    );
    expect(ms, `${name}: milliseconds`).toBeGreaterThan(80);
    expect(SOUNDS[name].seconds * 1000, name).toBeGreaterThanOrEqual(ms);
    // Quiet, but not so quiet that nobody hears it.
    expect(peak, `${name}: dBFS at its loudest`).toBeLessThan(-12);
    expect(peak, `${name}: dBFS at its loudest`).toBeGreaterThan(-26);
    // It begins and ends at nothing, and never jumps: that would be a click.
    expect(first, name).toBeLessThan(0.0001);
    expect(last, name).toBe(0);
    expect(step, `${name}: from one sample to the next`).toBeLessThan(0.02);
    expect(high, `${name}: dB above 4 kHz`).toBeLessThan(-35);
  }
});
