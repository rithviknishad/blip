import { expect, test, type Page } from "@playwright/test";

import { markers, signIn, standInSampleWorld } from "../helpers/app";

/**
 * The exit test of Phase 1 with the real AI, in Safari's engine, against the
 * real API. It costs about one cent, so only `make check-live` runs it. What
 * the AI says differs each time: this looks at what the app does with it.
 */
const FERRY = "20000000-0000-4000-8000-000000000001";
const STAMPS_IN_MALAYALAM =
  "നാളെ രാവിലെ പത്തു മണിക്ക് പോസ്റ്റ് ഓഫീസിൽ നിന്ന് സ്റ്റാമ്പ് വാങ്ങണം";
/** The sample's Monday is today: `scripts/check-e2e-real.sh live`. */
const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
}).format(new Date());

const line = (page: Page) => page.locator("p.brief");
const notice = (page: Page, text: string) =>
  page.locator("[data-sonner-toast]", { hasText: text });

/** Types a sentence, waits for the answer, and says how long it took. */
async function say(page: Page, words: string) {
  const bar = page.getByRole("textbox", { name: "Tell me what to do" });
  const started = Date.now();
  await bar.fill(words);
  await bar.press("Enter");
  await expect(page.getByText("Thinking…")).toBeVisible();
  await expect
    .poll(
      async () =>
        (await page.getByText("Thinking…").count()) === 0 ||
        (await page.getByRole("alertdialog").count()) > 0,
      { timeout: 20_000, intervals: [100] },
    )
    .toBe(true);
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  // A question that waits for a yes stands in its dialog, and nowhere else.
  const answer = await line(page)
    .or(page.getByRole("alertdialog"))
    .first()
    .innerText();
  console.log(`${seconds} s  "${words}"\n         ${answer}`);
}

test("a day with the real AI", async ({ page }, info) => {
  test.setTimeout(150_000);
  const problems: string[] = [];
  page.on("pageerror", ({ message }) => problems.push(message));
  await page
    .context()
    .route("https://www.google.com/**", (route) => route.abort());
  await page.clock.setFixedTime(new Date(`${today}T06:20:00+05:30`));
  await standInSampleWorld(page);
  await signIn(page, info, "sample");

  await test.step("the brief names the ferry, which leaves in 20 minutes", async () => {
    await expect(line(page)).toContainText(/ferry/i);
    await expect(line(page)).not.toHaveText(/^Next: /, { timeout: 20_000 });
    console.log(`brief    ${await line(page).innerText()}`);
    await expect(page.locator(".obj-tag")).toContainText("Catch the ferry");
  });

  await test.step("one sentence, two missions, one Undo", async () => {
    const before = await markers(page).count();
    const words =
      "Drop the library books at the community garden at five, and buy a lamp at the night market tomorrow evening";
    await say(page, words);
    await expect(notice(page, "2 missions on the map.")).toBeVisible();
    await expect(markers(page)).toHaveCount(before + 2);
    await page.screenshot({ path: info.outputPath("two.jpg"), type: "jpeg" });
    await notice(page, "2 missions on the map.")
      .getByRole("button", { name: "Undo" })
      .click();
    await expect(markers(page)).toHaveCount(before);
  });

  await test.step("a week of different times", async () => {
    await say(
      page,
      "Ferry this week: tomorrow 7:15, the day after off, then 2 pm on the two days after that",
    );
    await expect(notice(page, "Catch the ferry: 4 days set.")).toBeVisible();
  });

  await test.step("what now? opens the ferry", async () => {
    await say(page, "What now?");
    await expect(page).toHaveURL(new RegExp(FERRY));
    const card = page.getByRole("region", { name: "Catch the ferry" });
    await expect(card).toBeVisible();
    await page.screenshot({ path: info.outputPath("now.jpg"), type: "jpeg" });
    await card.getByRole("link", { name: "Close" }).click();
  });

  await test.step("Malayalam in, English on the screen", async () => {
    await say(page, STAMPS_IN_MALAYALAM);
    await expect(notice(page, "On the map.")).toBeVisible();
    await page.getByRole("link", { name: "All missions" }).click();
    await expect(
      page.getByRole("region", { name: "Missions" }).getByText(/stamp/i),
    ).toBeVisible();
    expect(await page.locator("body").innerText()).not.toMatch(/[ഀ-ൿ]/u);
    await page.getByRole("button", { name: "Close" }).click();
  });

  await test.step("a place it does not know: a question with answers to tap", async () => {
    await say(page, "Drop the ladder at my uncle's");
    await expect(line(page)).toContainText("?");
    const answers = page.getByRole("group", { name: "Answers" });
    await expect(answers.getByRole("button").first()).toBeVisible();
    await page.screenshot({ path: info.outputPath("ask.jpg"), type: "jpeg" });
    await answers.getByRole("button", { name: "Close" }).click();
  });

  await test.step("nothing is deleted without a yes", async () => {
    await say(page, "Delete the viewpoint mission");
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(/viewpoint/i);
    await dialog.getByRole("button", { name: "Keep it" }).click();
    await page.getByRole("link", { name: "All missions" }).click();
    await expect(
      page.getByRole("region", { name: "Missions" }).getByText(/viewpoint/i),
    ).toBeVisible();
  });

  expect(problems).toEqual([]);
});
