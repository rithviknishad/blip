import { expect, test, type Page, type TestInfo } from "@playwright/test";

import {
  expectAccessible,
  mapPixels,
  markers,
  quietConsole,
  setSampleTime,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

const QUEUE = { command: "blip.mock.ai.command", brief: "blip.mock.ai.brief" };
const FERRY = "Catch the ferry";
const FERRY_ID = "20000000-0000-4000-8000-000000000001";
const STALL = "Open the market stall";
const VIEWPOINT = "Find the harbour viewpoint";
const VIEWPOINT_ID = "20000000-0000-4000-8000-000000000008";
const POST_PLACE = "10000000-0000-4000-8000-000000000004";
const GALLERY_PLACE = "10000000-0000-4000-8000-000000000006";
/** The first sentence of the bar's suggestions. It asks what to do now. */
const BRIEF_PATH = "/api/v1/ai/brief/";
/** `--route` in tokens.css, and the water in map-day.json. */
const ROUTE = "#ff6b5e";
const WATER_BY_DAY = "#3fbfc6";
/** The line has at least this many pixels, on every screen. Without it there are none. */
const LINE = 300;
const WHAT_NOW = "I have an hour free. What now?";

const bar = (page: Page) =>
  page.getByRole("textbox", { name: "Tell me what to do" });
const objective = (page: Page) => page.locator(".obj-tag");
const objectiveTime = (page: Page) => objective(page).locator(".m b");
const card = (page: Page, title: string) =>
  page.getByRole("region", { name: title });

/** The next answers of the director, first one first. Taken off as they are used. */
async function queueCommands(page: Page, answers: object[]) {
  await page.evaluate(
    ([key, value]) => sessionStorage.setItem(key, value),
    [QUEUE.command, JSON.stringify(answers)],
  );
}

const proposal = (patch: object) => ({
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

const create = (ref: string, title: string, kind: string, place: string) => ({
  name: "create_mission",
  args: { ref, title, kind, place_id: place, starts_on: "2026-12-28" },
});

/** Types a sentence and sends it with a tap on the send button. */
async function say(page: Page, text: string) {
  await bar(page).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

/**
 * The day's clock. The app reads it again when it becomes visible, as when a
 * phone wakes up. No reload: that would cut off what the page still loads, and
 * a user does not do it either.
 */
async function atTime(page: Page, local: string) {
  await setSampleTime(page, local);
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
}

/** To another screen inside the app, as a link does it. */
const go = (page: Page, path: string) =>
  page.evaluate((to) => window.history.pushState(null, "", to), path);

/** The newest notice that says `text`. Each round leaves an older one behind. */
const notice = (page: Page, text: string) =>
  page.locator("[data-sonner-toast]", { hasText: text }).last();
const undoOf = (page: Page, text: string) =>
  notice(page, text).getByRole("button", { name: "Undo" });

/**
 * One journey through the day, from the map to Done. It runs on every project.
 * On `real` the text provider is the fake one, so the sentences of steps 2, 3
 * and 6 are replaced by the form and the list.
 */
test("a day from the map to done", async ({ page }, info: TestInfo) => {
  const real = info.project.name === "real";
  const desktop = info.project.name === "desktop";
  // On `real` the fake provider refuses to make a brief, so the server answers
  // 503 to it and the app shows the plain line. The browser logs that one answer.
  const quiet = quietConsole(page, real ? [/status of 503/] : []);
  const failed: string[] = [];
  page.on("response", (response) => {
    if (response.status() >= 400)
      failed.push(`${response.status()} ${new URL(response.url()).pathname}`);
  });
  // Directions open a map in a new tab. The test stays in the app.
  await page
    .context()
    .route("https://www.google.com/**", (route) => route.abort());
  // Monday, 6:20: the ferry leaves at 6:40, with its own window in the sample.
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info, "sample");

  await test.step("1. the app opens on the map, with the objective and a line", async () => {
    await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
    await expect(objective(page).locator(".t")).toHaveText(FERRY);
    await expect(objectiveTime(page)).toHaveText("6:40 AM");
    await expect(page.locator("p.brief")).toBeVisible();
    await expectAccessible(page);
  });

  await test.step("2. one sentence makes two missions, and one Undo removes both", async () => {
    // The real provider cannot make two missions in one sentence, so there the
    // form makes them one at a time. Its notice has one Undo, for the second.
    for (let round = 0; round < (real ? 1 : 2); round++) {
      const before = await markers(page).count();
      if (real) {
        await go(page, "/missions/new");
        await page.getByLabel("What", { exact: true }).fill("Post the letters");
        await page.getByRole("radio", { name: "Chores" }).click();
        await page.getByRole("combobox", { name: "Where" }).click();
        await page
          .getByRole("option", { name: "Old town post office" })
          .click();
        await page.getByRole("button", { name: "Save mission" }).click();
        await expect(notice(page, "Post the letters saved")).toBeVisible();
        await page.getByRole("link", { name: "Close" }).click();

        await page.getByRole("link", { name: "All missions" }).click();
        await page.getByRole("link", { name: "New mission" }).click();
        await page
          .getByLabel("What", { exact: true })
          .fill("See the harbour gallery");
        await page.getByRole("radio", { name: "Explore" }).click();
        await page.getByRole("combobox", { name: "Where" }).click();
        await page.getByRole("option", { name: "Harbour gallery" }).click();
        await page.getByRole("button", { name: "Save mission" }).click();
        await expect(
          notice(page, "See the harbour gallery saved"),
        ).toBeVisible();
        await page.getByRole("link", { name: "Close" }).click();
        await expect.poll(() => markers(page).count()).toBe(before + 2);
        await undoOf(page, "See the harbour gallery saved").click();
        await expect(notice(page, "Undone")).toBeVisible();
        await expect.poll(() => markers(page).count()).toBe(before + 1);
      } else {
        await queueCommands(page, [
          proposal({
            commands: [
              create("new-1", "Post the letters", "chore", POST_PLACE),
              create(
                "new-2",
                "See the harbour gallery",
                "exploration",
                GALLERY_PLACE,
              ),
            ],
            reply: "Two on the map.",
          }),
        ]);
        await say(page, "Post the letters, then see the harbour gallery");
        await expect(notice(page, "2 missions on the map.")).toBeVisible();
        await expect(page.getByRole("button", { name: "Send" })).toBeHidden();
        await expect.poll(() => markers(page).count()).toBe(before + 2);
        await undoOf(page, "2 missions on the map.").click();
        await expect(notice(page, "Undone")).toBeVisible();
        await expect.poll(() => markers(page).count()).toBe(before);
      }
    }
  });

  await test.step("3. a week of different times sets each day", async () => {
    // Monday 06:50, Wednesday 14:10, Thursday 08:20 and Friday 21:40. Tuesday is cancelled in the sample.
    const days = [
      { date: "2026-12-28", window_start: "06:50", window_end: "07:20" },
      { date: "2026-12-30", window_start: "14:10", window_end: "14:40" },
      { date: "2026-12-31", window_start: "08:20", window_end: "08:50" },
      { date: "2027-01-01", window_start: "21:40", window_end: "00:15" },
    ];
    if (real) {
      await go(page, `/missions/${FERRY_ID}/edit`);
      const from = { Mon: "06:50", Wed: "14:10", Thu: "08:20", Fri: "21:40" };
      for (const [day, time] of Object.entries(from)) {
        await page.getByLabel(`${day}, from`, { exact: true }).fill(time);
      }
      await page.getByLabel("Thu, to", { exact: true }).fill("08:50");
      await page.getByRole("button", { name: "Save mission" }).click();
      await expect(page.getByText(`${FERRY} saved`)).toBeVisible();
    } else {
      await queueCommands(page, [
        proposal({
          commands: [
            {
              name: "set_days",
              args: { mission_id: FERRY_ID, days },
            },
          ],
          reply: "Set.",
        }),
      ]);
      await say(
        page,
        "Monday 6:50, Wednesday 2:10 PM, Thursday 8:20, Friday 9:40 PM",
      );
      await expect(page.getByText(`${FERRY}: 4 days set.`)).toBeVisible();
    }
    await go(page, "/");
    await expect(objectiveTime(page)).toHaveText("6:50 AM");
    // On Wednesday the stall opens first. The ferry is in the list, at its own time.
    await atTime(page, "2026-12-30T06:20");
    if (!desktop)
      await page.getByRole("link", { name: "All missions" }).click();
    await expect(
      page
        .getByRole("region", { name: "Later today" })
        .getByRole("link", { name: new RegExp(`^${FERRY}`) }),
    ).toContainText("2:10 PM");
    await atTime(page, "2026-12-28T06:20");
    await go(page, "/");
    await expect(objectiveTime(page)).toHaveText("6:50 AM");
  });

  await test.step("4. start the ferry: the line, its distance and the directions", async () => {
    await objective(page).click();
    await expect(page).toHaveURL(new RegExp(FERRY_ID));
    await card(page, FERRY)
      .getByRole("button", { name: /^Start/ })
      .click();
    await expect(page.getByText(`${FERRY} started`)).toBeVisible();
    await expect(card(page, FERRY).getByRole("status")).toHaveText(
      /^On the way/,
    );
    await expect(
      card(page, FERRY).getByRole("link", { name: "Directions" }),
    ).toHaveAttribute("href", /destination=9\.98388%2C76\.27284$/);

    await go(page, "/");
    await expect(page.locator(".wp")).toHaveText(/^\d[\d.,]* (m|km)$/);
    await expect.poll(() => mapPixels(page, ROUTE)).toBeGreaterThan(LINE);
    await expect(page.locator(".me")).toBeAttached();
    // At 6:45 the map changes from sunset to day. All of it is still there.
    const look = page.locator("html");
    await expect(look).toHaveAttribute("data-theme", "sunset");
    await atTime(page, "2026-12-28T06:46");
    await expect(look).toHaveAttribute("data-theme", "day");
    // The new look is drawn a moment after the page says so: the water is light.
    await expect
      .poll(() => mapPixels(page, WATER_BY_DAY))
      .toBeGreaterThan(9000);
    expect(await mapPixels(page, ROUTE)).toBeGreaterThan(LINE);
    await expect(page.locator(".wp")).toBeAttached();
    await expect(page.locator(".me")).toBeAttached();
    // Pan the map away from the ferry, so that its arrow shows at the edge.
    await page.getByRole("region", { name: "Map" }).focus();
    await expect
      .poll(
        async () => {
          await page.keyboard.press("ArrowLeft");
          return page.locator(".edge").count();
        },
        { timeout: 15_000 },
      )
      .toBeGreaterThan(0);

    await expectAccessible(page);
  });

  await test.step("5. done: the banner, Unlocked, and the stall is open", async () => {
    await atTime(page, "2026-12-28T06:51");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await objective(page).click();
    await card(page, FERRY).getByRole("button", { name: /^Done/ }).click();
    const banner = page.locator(".banner");
    await expect(banner).toContainText("Mission complete");
    await expect(banner).toContainText(FERRY);
    // With reduced motion the banner holds still.
    await expect(banner).toHaveCSS("animation-name", "hold");
    const held = await banner.boundingBox();
    await page.evaluate(
      () =>
        new Promise((done) =>
          requestAnimationFrame(() => requestAnimationFrame(done)),
        ),
    );
    expect(await banner.boundingBox()).toEqual(held);
    await expect(page.getByText(`Unlocked: ${STALL}`)).toBeVisible();
    // Then it goes away by itself.
    await expect(page.locator(".banner-clip")).toBeHidden({ timeout: 5000 });
    await page.emulateMedia({ reducedMotion: "no-preference" });

    await go(page, "/missions");
    await expect(
      page.getByRole("link", { name: new RegExp(`^${STALL}`) }).first(),
    ).not.toContainText(`Finish "${FERRY}" first`);
    await expectAccessible(page);
  });

  await test.step("6. What now? opens a mission that is available", async () => {
    if (real) {
      // On a phone the list is a sheet, opened from the bar's corner.
      if (!desktop)
        await page.getByRole("link", { name: "All missions" }).click();
      await page
        .getByRole("link", { name: new RegExp(`^${VIEWPOINT}`) })
        .first()
        .click();
      await expect(page).toHaveURL(new RegExp(VIEWPOINT_ID));
    } else {
      await go(page, "/");
      const reply = "The viewpoint is free now.";
      await queueCommands(page, [
        proposal({ reply, mission_id: VIEWPOINT_ID }),
      ]);
      await bar(page).click();
      await page.getByRole("button", { name: WHAT_NOW }).click();
      await page.getByRole("button", { name: "Send" }).click();
      await expect(page.locator("p.brief")).toContainText(reply);
      await expect(page).toHaveURL(new RegExp(VIEWPOINT_ID));
    }
    await expect(card(page, VIEWPOINT)).toBeVisible();
  });

  await test.step("7. chores are hidden and shown again", async () => {
    await go(page, "/");
    const chores = page
      .getByRole("button", { name: /^Chores, \d+ left$/ })
      .first();
    await expect(chores).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
    const shown = await markers(page).count();
    await chores.click();
    await expect(chores).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => markers(page).count()).toBeLessThan(shown);
    await chores.click();
    await expect(chores).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => markers(page).count()).toBe(shown);
  });

  if (desktop)
    await test.step("8. on desktop, s starts and d finishes the open mission", async () => {
      await go(page, "/");
      await page
        .getByRole("link", { name: new RegExp(`^${VIEWPOINT}`) })
        .first()
        .click();
      await expect(page.locator('[data-key="s"]')).toBeVisible();
      await page.keyboard.press("s");
      await expect(
        page
          .locator("aside.board")
          .getByRole("link", { name: new RegExp(`${VIEWPOINT}.*On the way`) }),
      ).toBeVisible();
      // The main button counts no tap for a moment after a change, by the page's
      // clock, so the clock moves on before the next key.
      await expect(card(page, VIEWPOINT).getByRole("status")).toHaveText(
        /^On the way/,
      );
      await setSampleTime(page, "2026-12-28T06:52");
      await page.keyboard.press("d");
      await expect(card(page, VIEWPOINT).getByRole("status")).toHaveText(
        "Done",
      );
      await expect(page.locator(".banner")).toContainText(VIEWPOINT);
    });

  quiet();
  expect(failed.filter((line) => line !== `503 ${BRIEF_PATH}`)).toEqual([]);
});
