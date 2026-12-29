import { expect, test, type Page } from "@playwright/test";

import {
  expectAccessible,
  holdAndSay,
  markers,
  quietConsole,
  setSampleTime,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

/** What the AI makes of the words. The places come from the map of the tests. */
const queueNearby = (page: Page, nearby: object = {}) =>
  page.evaluate(
    (list) => sessionStorage.setItem("blip.mock.ai.command", list),
    JSON.stringify([
      {
        status: 200,
        body: {
          commands: [],
          reply: "",
          question: null,
          options: [],
          mission_id: null,
          free_minutes: null,
          nearby: {
            what: "supermarkets",
            kinds: ["supermarket"],
            words: [],
            ...nearby,
          },
        },
      },
    ]),
  );
const pins = (page: Page) => page.locator(".found-spot");
const answers = (page: Page) => page.getByRole("group", { name: "Answers" });
const card = (page: Page) => page.locator(".card:visible");

test.beforeEach(async ({ page }, info) => {
  await setSampleTime(page, "2026-12-28T13:00");
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect(markers(page).first()).toBeVisible();
});

test("typed: the closest on the map with their numbers, and one of them becomes a mission", async ({
  page,
}, info) => {
  const expectQuiet = quietConsole(page);
  await queueNearby(page);
  const bar = page.getByRole("textbox", { name: "Tell me what to do" });
  await bar.fill("supermarkets around me");
  await bar.press("Enter");
  await expect(page.getByText(/^\d supermarkets on the map\./)).toBeVisible();
  const count = await answers(page)
    .getByRole("button", { name: /^\d\. / })
    .count();
  expect(count).toBeGreaterThan(1);
  await expect(pins(page)).toHaveCount(count);
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath("found.jpg"), type: "jpeg" });

  await answers(page).getByRole("button", { name: /^1\. / }).click();
  await expect(card(page)).toHaveCount(1);
  await expect(card(page)).toContainText("away");
  await expect(answers(page)).toBeHidden();
  await expect(pins(page)).toHaveCount(count);
  await expect(
    card(page).getByRole("link", { name: "Directions" }),
  ).toHaveAttribute("href", /google\.com\/maps\/dir/);
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath("card.jpg"), type: "jpeg" });

  // Another pin, to compare.
  const first = await card(page).getByRole("heading").textContent();
  await page.getByRole("button", { name: /^2\. / }).focus();
  await page.keyboard.press("Enter");
  await expect(card(page).getByRole("heading")).not.toHaveText(first!);

  const before = await markers(page).count();
  await card(page).getByRole("button", { name: "Add" }).click();
  await expect(page.getByText("On the map.", { exact: true })).toBeVisible();
  await expect(pins(page)).toHaveCount(0);
  await expect(markers(page)).toHaveCount(before + 1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone")).toBeVisible();
  expectQuiet();
});

test("spoken: said, shown, and picked aloud", async ({ page }, info) => {
  await queueNearby(page);
  await holdAndSay(page, "Any supermarkets around me");
  const panel = page.getByRole("region", { name: "Talk to Blip" });
  await expect(panel).toContainText(/\d supermarkets on the map\./);
  await expect(pins(page).first()).toBeVisible();
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath("spoken.jpg"), type: "jpeg" });
  await holdAndSay(page, "The second one");
  await expect(panel).toBeHidden();
  await expect(card(page)).toHaveCount(1);
  await card(page).getByRole("button", { name: "Close" }).click();
  await expect(pins(page)).toHaveCount(0);
});

test("none of that kind: it says so", async ({ page }) => {
  await queueNearby(page, { what: "ice rinks", kinds: ["ice_rink"] });
  const bar = page.getByRole("textbox", { name: "Tell me what to do" });
  await bar.fill("is there an ice rink");
  await bar.press("Enter");
  await expect(
    page.getByText("I found no ice rinks within 3 km."),
  ).toBeVisible();
  await expect(pins(page)).toHaveCount(0);
});
