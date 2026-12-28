import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  expectAccessible,
  markers,
  microphone,
  pass,
  say,
  setSampleTime,
  settledMap,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

const board = (page: Page) => page.locator("aside.board");
const today = (page: Page) =>
  page.getByRole("region", { name: "Today", exact: true });
const bar = (page: Page) =>
  page.getByRole("textbox", { name: "Tell me what to do" });

/** The ferry, at 06:40 on the sample Monday. Its card has a Start and a Done. */
const FERRY = "Catch the ferry";

test("the board shows the day of the clock, with the missions on the track as links", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);

  await expect(board(page)).toBeVisible();
  // The page has its own h1 (the app's name), so the board's heading is an h2.
  await expect(
    board(page).getByRole("heading", { level: 2, name: "Missions" }),
  ).toBeVisible();
  await expect(board(page).getByText("Monday, 6:20 AM")).toBeVisible();

  await expect(today(page).getByRole("link", { name: FERRY })).toBeVisible();
  // A slot is a link to its mission, and it has the same name as the list's row.
  await expect(today(page).getByRole("link", { name: FERRY })).toHaveAttribute(
    "href",
    /\/missions\//,
  );
  await expect(today(page).locator(".now")).toHaveCount(1);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);
  await expectAccessible(page);

  await page.screenshot({
    path: info.outputPath("desktop-1440.jpg"),
    type: "jpeg",
  });
});

test("the board stays away while a spot is picked for a form", async ({
  page,
}, info) => {
  await signIn(page, info);
  await page.goto("/places/new");
  await page.getByLabel("Name", { exact: true }).fill("Lighthouse");
  await page.getByRole("button", { name: "Drop a pin" }).click();
  await expect(
    page.getByRole("button", { name: "Use this spot" }),
  ).toBeVisible();
  await expect(board(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Use this spot" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
    "Lighthouse",
  );

  // Not `toBeFocused`: that also wants the window to be the active one of the computer.
  const hasFocus = (target: Locator) =>
    target.evaluate((element) => element === document.activeElement);
  // The app puts the focus back on the button of the pin. Before that, it would take it
  // from the field again.
  const pin = page.getByRole("button", { name: /^(Drop a|Move the) pin$/ });
  await expect.poll(() => hasFocus(pin)).toBe(true);
  // Escape leaves the field, and then the form: that one asks first.
  const name = page.getByLabel("Name", { exact: true });
  await name.focus();
  await page.keyboard.press("Escape");
  await expect.poll(() => hasFocus(name)).toBe(false);
  await page.keyboard.press("Escape");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Discard changes?");
  await dialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue(
    "Lighthouse",
  );
});

test("at 1024 px the board is there, and the day leaves its room to the objective", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await page.setViewportSize({ width: 1024, height: 768 });

  await expect(board(page)).toBeVisible();
  await expect(today(page)).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 768 });
  await expect(today(page).getByRole("link", { name: FERRY })).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expectAccessible(page);

  await page.screenshot({
    path: info.outputPath("desktop-1024.jpg"),
    type: "jpeg",
  });
});

test("below 1024 px the board, the day and the keys are not there", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await signIn(page, info);
  await page.setViewportSize({ width: 1023, height: 768 });

  await expect(board(page)).toHaveCount(0);
  await expect(today(page)).toHaveCount(0);

  // The chips of the legend are there on a phone, but no key presses them.
  const chores = page.getByRole("button", { name: /^Chores, \d+ left$/ });
  await expect(chores).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("2");
  await expect(chores).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("/");
  await expect(bar(page)).not.toBeFocused();
});

test("the keys press their buttons: / the bar, m the map, l me, 1 2 3 the kinds", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect.poll(() => markers(page).count()).toBeGreaterThan(0);

  await page.keyboard.press("/");
  await expect(bar(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bar(page)).not.toBeFocused();

  await page.keyboard.press("m");
  await expect(
    page.getByRole("button", { name: "Switch to 3D" }),
  ).toBeVisible();
  await page.keyboard.press("m");
  await expect(
    page.getByRole("button", { name: "Switch to 2D" }),
  ).toBeVisible();

  const before = await settledMap(page);
  await page.keyboard.press("l");
  const after = await settledMap(page);
  // The tap must have done something, or the silence below proves nothing.
  expect(after.equals(before)).toBe(false);

  // 1, 2 and 3 press the three chips of the legend, one kind each.
  const chips = [
    ["1", /^Main, \d+ left$/],
    ["2", /^Chores, \d+ left$/],
    ["3", /^Explore, \d+ left$/],
  ] as const;
  for (const [key, name] of chips) {
    const chip = page.getByRole("button", { name });
    const count = await markers(page).count();
    await page.keyboard.press(key);
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await expect.poll(() => markers(page).count()).toBeLessThan(count);
    await page.keyboard.press(key);
    await expect(chip).toHaveAttribute("aria-pressed", "true");
  }
  await expectAccessible(page);
});

test("s starts the open mission, and the board says so", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);

  await today(page).getByRole("link", { name: FERRY }).click();
  await expect(page).toHaveURL(/\/missions\//);
  await expect(page.locator('[data-key="s"]')).toBeVisible();

  await page.keyboard.press("s");
  await expect(
    board(page).getByRole("link", { name: /Catch the ferry.*On the way/ }),
  ).toBeVisible();
  await expect(page.locator('[data-key="s"]')).toHaveCount(0);
  await expectAccessible(page);
});

test("d marks the open mission done, and its slot is marked done", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);

  await today(page).getByRole("link", { name: FERRY }).click();
  await expect(page.locator('[data-key="d"]')).toBeEnabled();
  // Done is not the main button while the mission is not started, so no
  // tap guard waits for the clock.
  await page.keyboard.press("d");
  await expect(today(page).getByRole("link", { name: FERRY })).toHaveClass(
    /\bdim\b/,
  );
  // A finished slot is dark, and its words can still be read.
  await expectAccessible(page);
});

/** Here, because only Chrome takes the touches of a test. */
test.describe("voice, with a real finger", () => {
  test.use({ hasTouch: true });

  test("hold, slide and tap are what they say, and no click comes after", async ({
    page,
  }, info) => {
    await setSampleTime(page);
    await standInSampleWorld(page);
    await signIn(page, info);
    const answer = { commands: [], question: null, options: [] };
    await page.evaluate(
      (list) => sessionStorage.setItem("blip.mock.ai.command", list),
      JSON.stringify(
        ["One.", "Two."].map((reply) => ({
          status: 200,
          body: { ...answer, reply, mission_id: null },
        })),
      ),
    );
    const panel = page.getByRole("region", { name: "Talk to Blip" });
    const chrome = await page.context().newCDPSession(page);
    /** Without a place, the finger goes. */
    const touch = (
      type: "touchStart" | "touchMove" | "touchEnd",
      ...touchPoints: { x: number; y: number }[]
    ) => chrome.send("Input.dispatchTouchEvent", { type, touchPoints });
    const thumb = async () => {
      const box = (await microphone(page).boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };

    await say(page, "Post the parcel");
    let at = await thumb();
    await touch("touchStart", at);
    await expect(panel).toContainText("Post the parcel");
    await pass(page, 400);
    await touch("touchMove", { ...at, x: at.x - 40 });
    await touch("touchEnd");
    await expect(panel).toContainText("One.");

    // A tap in the panel, where "Send" then comes to the same place.
    await say(page, "Water the garden");
    at = await thumb();
    await touch("touchStart", at);
    await touch("touchEnd");
    await expect(panel).toContainText("Water the garden");
    await pass(page, 500);
    await expect(panel).toContainText("Tap the arrow to send");
    await panel.getByRole("button", { name: "Send" }).tap();
    await expect(panel).toContainText("Two.");

    await say(page, "Never mind");
    at = await thumb();
    await touch("touchStart", at);
    await expect(panel).toContainText("Never mind");
    for (let left = 20; left <= 120; left += 20)
      await touch("touchMove", { ...at, x: at.x - left });
    await expect(panel).toContainText("Let go to throw it away");
    await touch("touchEnd");
    await expect(panel).toContainText("Two.");
  });
});
