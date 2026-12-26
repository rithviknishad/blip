import { expect, test, type Page } from "@playwright/test";

import {
  expectAccessible,
  markers,
  quietConsole,
  setSampleTime,
  setServerDown,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

const GALLERY = "10000000-0000-4000-8000-000000000006";
const GARDEN = "10000000-0000-4000-8000-000000000005";
const POST_THE_PARCEL = "20000000-0000-4000-8000-000000000004";
const WATER_FILTER = "20000000-0000-4000-8000-000000000005";
const MARKET_STALL = "20000000-0000-4000-8000-000000000002";

/** The next answers of the director, first one first. */
const queueAnswers = (page: Page, ...answers: object[]) =>
  page.evaluate(
    (list) => sessionStorage.setItem("blip.mock.ai.command", list),
    JSON.stringify(
      answers.map((patch) => ({
        status: 200,
        body: {
          commands: [],
          reply: "",
          question: null,
          options: [],
          mission_id: null,
          ...patch,
        },
      })),
    ),
  );

/** I say this, as soon as the microphone is open. */
const say = (page: Page, sentence: string) =>
  page.evaluate(
    (words) => sessionStorage.setItem("blip.mock.voice", words),
    JSON.stringify([sentence]),
  );

const create = (ref: string, title: string, place_id: string) => ({
  name: "create_mission",
  args: { ref, title, kind: "chore", place_id, starts_on: "2026-12-28" },
});
const remove = (mission_id: string) => ({
  commands: [{ name: "delete_mission", args: { mission_id } }],
  reply: "The parcel is gone.",
});

const panel = (page: Page) =>
  page.getByRole("region", { name: "Talk to Blip" });
const bar = (page: Page) =>
  page.getByRole("textbox", { name: "Tell me what to do" });
/** The only tap of a conversation. */
const tapTheMicrophone = (page: Page) =>
  page.getByRole("button", { name: "Talk to Blip" }).click();

/** The mock keeps its missions in sessionStorage. */
const missionIds = (page: Page) =>
  page.evaluate(() => {
    const state = JSON.parse(
      sessionStorage.getItem("blip.mock.state") ?? "{}",
    ) as { missions?: { id: string }[] };
    return state.missions?.map(({ id }) => id) ?? [];
  });

/** How often Blip's voice was heard. The silence that unlocks it does not count. */
const timesSpoken = (page: Page) =>
  page.evaluate(() => (window as unknown as { spoken: number }).spoken);

test.beforeEach(async ({ page }, info) => {
  await page.addInitScript(() => {
    const counted = window as unknown as { spoken: number };
    counted.spoken = -1;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      counted.spoken++;
      return play.call(this);
    };
  });
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect(markers(page).first()).toBeVisible();
});

test("two tasks in one sentence: both markers land, Blip says so, and Undo takes them back", async ({
  page,
}) => {
  const expectQuiet = quietConsole(page);
  const before = await markers(page).count();
  await queueAnswers(page, {
    commands: [
      create("new-1", "Return the ladder", GARDEN),
      create("new-2", "Buy a poster", GALLERY),
    ],
    reply: "Ladder to the garden, then a poster at the gallery.",
  });
  await say(page, "Return the ladder and then buy a poster at the gallery");

  await tapTheMicrophone(page);
  await expect(panel(page)).toContainText("Return the ladder and");
  await expect(bar(page)).toBeHidden();
  await expect(panel(page)).toContainText("Ladder to the garden");
  await expect(markers(page)).toHaveCount(before + 2);
  await expect(page.getByText("2 missions on the map.")).toBeVisible();
  // It is said once: the objective at the top does not repeat it.
  await expect(page.getByText("Ladder to the garden")).toHaveCount(1);
  await expect.poll(() => timesSpoken(page)).toBe(1);
  await expectAccessible(page);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone")).toBeVisible();
  await expect(markers(page)).toHaveCount(before);
  expectQuiet();
});

test("a question, answered aloud", async ({ page }) => {
  const before = await markers(page).count();
  await queueAnswers(
    page,
    {
      question: "Which one goes back?",
      options: ["The ladder", "The poster"],
    },
    {
      commands: [create("new-1", "Return the ladder", GARDEN)],
      reply: "Ladder, back to the garden.",
    },
  );
  await say(page, "Take it back to the garden");
  await tapTheMicrophone(page);
  await expect(panel(page)).toContainText("Which one goes back?");
  await expect(page.getByText("Which one goes back?")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "The poster" })).toBeVisible();
  await expectAccessible(page);

  const asked = page.waitForFunction(
    () => (sessionStorage.getItem("blip.mock.ai.command") ?? "[]") === "[]",
  );
  await say(page, "The ladder please");
  await asked;
  await expect(panel(page)).toContainText("Ladder, back to the garden.");
  await expect(markers(page)).toHaveCount(before + 1);
});

test("a delete needs a yes: no keeps it, other words are a new request, and yes deletes it", async ({
  page,
}) => {
  await queueAnswers(
    page,
    remove(POST_THE_PARCEL),
    remove(POST_THE_PARCEL),
    { reply: "Ferry at 6:40 AM." },
    remove(POST_THE_PARCEL),
  );
  const question = panel(page).getByText('Delete "Post the parcel"?');

  await say(page, "Delete the parcel");
  await tapTheMicrophone(page);
  await expect(question).toBeVisible();
  await expect(page.getByRole("button", { name: "Yes, delete" })).toBeVisible();
  await expect(page.getByRole("alertdialog")).toBeHidden();
  await expectAccessible(page);
  await say(page, "No");
  await expect(question).toBeHidden();
  await expect(panel(page)).toContainText("Listening");
  expect(await missionIds(page)).toContain(POST_THE_PARCEL);

  await say(page, "Delete the parcel");
  await expect(question).toBeVisible();
  await say(page, "Yes but when is the ferry");
  await expect(panel(page)).toContainText("Ferry at 6:40 AM.");
  expect(await missionIds(page)).toContain(POST_THE_PARCEL);

  await say(page, "Delete the parcel");
  await expect(question).toBeVisible();
  await say(page, "Yes");
  await expect(panel(page)).toContainText("The parcel is gone.");
  expect(await missionIds(page)).not.toContain(POST_THE_PARCEL);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => missionIds(page)).toContain(POST_THE_PARCEL);
});

test("a new plan for the day is one card, and a spoken yes changes all of it", async ({
  page,
}, info) => {
  const move = (
    mission_id: string,
    window_start: string,
    window_end: string,
  ) => ({
    name: "update_mission",
    args: { mission_id, window_start, window_end },
  });
  await queueAnswers(page, {
    commands: [
      move(MARKET_STALL, "10:00", "14:00"),
      move(POST_THE_PARCEL, "15:00", "16:00"),
    ],
    reply: "The day starts an hour later.",
  });
  await say(page, "I'm running late move everything");
  await tapTheMicrophone(page);
  const card = page.getByRole("region", { name: "Change 2 missions?" });
  await expect(card).toBeVisible();
  // The panel listens, and does not ask the same.
  await expect(page.getByText("Change 2 missions?")).toHaveCount(1);
  await expect(panel(page)).toContainText("Listening");
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath("plan.jpg"), type: "jpeg" });

  await say(page, "Yes");
  await expect(card).toBeHidden();
  await expect(panel(page)).toContainText("The day starts an hour later.");
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
});

test("I talk while Blip talks: the voice stops, and what I say is the next request", async ({
  page,
}) => {
  await queueAnswers(
    page,
    {
      reply: "The ferry leaves at 6:40 AM. After it, the stall opens at 9 AM.",
    },
    { reply: "The filter is free all day.", mission_id: WATER_FILTER },
  );
  await say(page, "What is next");
  await tapTheMicrophone(page);
  await expect(page.getByText("Blip is talking.")).toBeVisible();
  await say(page, "And what about the water filter today");
  await expect(panel(page)).toContainText("And what about");
  await expect(panel(page)).toContainText("The filter is free all day.");
  await expect(page).toHaveURL(new RegExp(WATER_FILTER));
});

test("Malayalam words never reach the screen, and lead to an English answer", async ({
  page,
}) => {
  await page.evaluate(() => {
    const seen = window as unknown as { malayalam: number };
    seen.malayalam = 0;
    const look = () => {
      const fields = [...document.querySelectorAll("input")];
      const text = document.body.innerText + fields.map(({ value }) => value);
      if (/\p{Script=Malayalam}/u.test(text)) seen.malayalam++;
    };
    new MutationObserver(look).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  });
  await queueAnswers(page, {
    commands: [create("new-1", "Buy a poster", GALLERY)],
    reply: "A poster from the gallery, tomorrow.",
  });
  await say(page, "നാളെ ഗാലറിയിൽ നിന്ന് ഒരു പോസ്റ്റർ വാങ്ങണം");
  await tapTheMicrophone(page);
  await expect(panel(page)).toContainText(
    "I hear you. I'll put it in English.",
  );
  await expect(panel(page)).toContainText("A poster from the gallery");

  // Nor when it fails. The bar cannot show them, so "Try again" keeps them.
  await page.evaluate(() =>
    sessionStorage.setItem(
      "blip.mock.ai.command",
      JSON.stringify([{ status: 500, body: {} }]),
    ),
  );
  await say(page, "നാളെ വേണ്ട മറ്റന്നാൾ മതി");
  await expect(panel(page)).toContainText("Voice dropped out.");
  await queueAnswers(page, { reply: "The day after tomorrow, then." });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(panel(page)).toContainText("The day after tomorrow, then.");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(bar(page)).toHaveValue("");
  expect(
    await page.evaluate(
      () => (window as unknown as { malayalam: number }).malayalam,
    ),
  ).toBe(0);
});

test("the AI is out of reach: what I said is in the bar", async ({ page }) => {
  await tapTheMicrophone(page);
  await expect(panel(page)).toContainText("Listening");
  await setServerDown(page, true);
  await say(page, "Post the parcel tomorrow after four");
  await expect(panel(page)).toContainText("Voice needs a connection.");
  await expectAccessible(page);
  await page.getByRole("button", { name: "Type instead" }).click();
  await expect(panel(page)).toBeHidden();
  await expect(bar(page)).toHaveValue("Post the parcel tomorrow after four");
});

test("the microphone closes when nobody speaks", async ({ page }) => {
  await tapTheMicrophone(page);
  await expect(panel(page)).toContainText("I didn't hear anything.", {
    timeout: 10_000,
  });
  await expectAccessible(page);
});
