import { expect, test, type Page, type TestInfo } from "@playwright/test";

import {
  expectAccessible,
  markers,
  quietConsole,
  setSampleTime,
  settledMap,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

const QUEUE = { command: "blip.mock.ai.command", brief: "blip.mock.ai.brief" };
const FERRY = "Catch the ferry";
const FERRY_ID = "20000000-0000-4000-8000-000000000001";
const STALL = "Open the market stall";
const VIEWPOINT = "Find the harbour viewpoint";
const VIEWPOINT_ID = "20000000-0000-4000-8000-000000000008";
const GALLERY = "See the new gallery";
const POST_PLACE = "10000000-0000-4000-8000-000000000004";
const GALLERY_PLACE = "10000000-0000-4000-8000-000000000006";
/** The first sentence of the bar's suggestions. It asks what to do now. */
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

/** The day's clock, then the page reads it again. */
async function atTime(page: Page, local: string) {
  await setSampleTime(page, local);
  await page.reload();
}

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
  const quiet = quietConsole(page);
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
    for (let round = 0; round < 2; round++) {
      const before = await markers(page).count();
      if (real) {
        // The form saves one mission at a time, so each has its own notice.
        for (const [title, kind, place] of [
          ["Post the letters", "Chores", "Old town post office"],
          ["See the harbour gallery", "Explore", "Harbour gallery"],
        ] as const) {
          await page.goto("/missions/new");
          await page.getByLabel("What", { exact: true }).fill(title);
          await page.getByRole("radio", { name: kind }).click();
          await page.getByRole("combobox", { name: "Where" }).click();
          await page.getByRole("option", { name: place }).click();
          await page.getByRole("button", { name: "Save mission" }).click();
          await expect(page.getByText(`${title} saved`)).toBeVisible();
        }
        await page.goto("/");
        await expect.poll(() => markers(page).count()).toBe(before + 2);
        await undoOf(page, "See the harbour gallery saved").click();
        await expect(notice(page, "Undone")).toBeVisible();
        await expect.poll(() => markers(page).count()).toBe(before + 1);
        await undoOf(page, "Post the letters saved").click();
        await expect.poll(() => markers(page).count()).toBe(before);
      } else {
        await queueCommands(page, [
          proposal({
            commands: [
              create("new-1", "Post the letters", "chore", POST_PLACE),
              create("new-2", "See the harbour gallery", "exploration", GALLERY_PLACE),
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
      await page.goto(`/missions/${FERRY_ID}/edit`);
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
      await say(page, "Monday 6:50, Wednesday 2:10 PM, Thursday 8:20, Friday 9:40 PM");
      await expect(page.getByText(`${FERRY}: 4 days set.`)).toBeVisible();
    }
    await page.goto("/");
    await expect(objectiveTime(page)).toHaveText("6:50 AM");
    // On Wednesday the ferry is the next one, at its own time.
    await atTime(page, "2026-12-30T06:20");
    await expect(objectiveTime(page)).toHaveText("2:10 PM");
    await atTime(page, "2026-12-28T06:20");
    await expect(objectiveTime(page)).toHaveText("6:50 AM");
  });

  await test.step("4. start the ferry: the line, its distance and the directions", async () => {
    await objective(page).click();
    await expect(page).toHaveURL(new RegExp(FERRY_ID));
    await card(page, FERRY)
      .getByRole("button", { name: /^Start/ })
      .click();
    await expect(page.getByText(`${FERRY} started`)).toBeVisible();
    await expect(card(page, FERRY).getByRole("status")).toHaveText(/^On the way/);
    await expect(card(page, FERRY).getByRole("link", { name: "Directions" })).toHaveAttribute(
      "href",
      /destination=9\.98388%2C76\.27284$/,
    );

    await page.goto("/");
    await expect(page.locator(".wp")).toHaveText(/^\d[\d.,]* (m|km)$/);
    await expect(page.locator(".me")).toBeAttached();
    // Pan the map away from the ferry, so that its arrow shows at the edge.
    await page.getByRole("region", { name: "Map" }).focus();
    await expect
      .poll(async () => {
        await page.keyboard.press("ArrowLeft");
        return page.locator(".edge").count();
      }, { timeout: 15_000 })
      .toBeGreaterThan(0);
    await settledMap(page);

    // The map changes its look. The line, the position and the arrow stay.
    await page.getByRole("button", { name: "Switch to 2D" }).click();
    await expect(page.getByRole("button", { name: "Switch to 3D" })).toBeVisible();
    await expect(page.locator(".wp")).toBeAttached();
    await expect(page.locator(".me")).toBeAttached();
    await expect(page.locator(".edge")).toHaveCount(1);
    await page.getByRole("button", { name: "Switch to 3D" }).click();
    await expect(page.getByRole("button", { name: "Switch to 2D" })).toBeVisible();
    await expectAccessible(page);
  });

  await test.step("5. done: the banner, Unlocked, and the stall is open", async () => {
    await atTime(page, "2026-12-28T06:21");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await objective(page).click();
    await card(page, FERRY)
      .getByRole("button", { name: /^Done/ })
      .click();
    const banner = page.locator(".banner");
    await expect(banner).toContainText("Mission complete");
    await expect(banner).toContainText(FERRY);
    // With reduced motion the banner holds still.
    await expect(banner).toHaveCSS("animation-name", "hold");
    const held = await banner.boundingBox();
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    expect(await banner.boundingBox()).toEqual(held);
    await expect(page.getByText(`Unlocked: ${STALL}`)).toBeVisible();
    // Then it goes away by itself.
    await expect(page.locator(".banner-clip")).toBeHidden({ timeout: 5000 });
    await page.emulateMedia({ reducedMotion: "no-preference" });

    await page.goto("/missions");
    await expect(
      page.getByRole("link", { name: new RegExp(`^${STALL}`) }),
    ).not.toContainText(`Finish "${FERRY}" first`);
    await expectAccessible(page);
  });

  await test.step("6. What now? opens a mission that is available", async () => {
    if (real) {
      // On a phone the list is a sheet, opened from the bar's corner.
      if (!desktop) await page.getByRole("link", { name: "All missions" }).click();
      await page.getByRole("link", { name: new RegExp(`^${VIEWPOINT}`) }).first().click();
      await expect(page).toHaveURL(new RegExp(VIEWPOINT_ID));
    } else {
      await page.goto("/");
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
    await page.goto("/");
    const chores = page.getByRole("button", { name: /^Chores, \d+ left$/ }).first();
    await expect(chores).toHaveAttribute("aria-pressed", "true");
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
    await page.goto("/");
    await page.getByRole("link", { name: new RegExp(`^${GALLERY}`) }).first().click();
    await expect(page.locator('[data-key="s"]')).toBeVisible();
    await page.keyboard.press("s");
    await expect(
      page.locator("aside.board").getByRole("link", { name: new RegExp(`${GALLERY}.*On the way`) }),
    ).toBeVisible();
    await page.keyboard.press("d");
    await expect(
      page.getByRole("region", { name: "Today", exact: true }).getByRole("link", { name: GALLERY }),
    ).toHaveClass(/\bdim\b/);
  });

  quiet();
});
