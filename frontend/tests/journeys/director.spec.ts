import { expect, test, type Page } from "@playwright/test";

import { expectAccessible, signIn, standInSampleWorld } from "../helpers/app";

const QUEUE = {
  command: "blip.mock.ai.command",
  brief: "blip.mock.ai.brief",
};
const POST_THE_PARCEL = "20000000-0000-4000-8000-000000000004";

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

const create = (ref: string, title: string) => ({
  name: "create_mission",
  args: { ref, title, kind: "chore", starts_on: "2026-12-28" },
});

const bar = (page: Page) =>
  page.getByRole("textbox", { name: "Tell me what to do" });

/** Types a sentence and sends it with a tap on the send button. */
async function say(page: Page, text: string) {
  await bar(page).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

test("two missions from one sentence give one notice, and Undo takes them back", async ({
  page,
}, info) => {
  await standInSampleWorld(page);
  await signIn(page, info);
  await queueCommands(page, [
    proposal({
      commands: [
        create("new-1", "Post the parcel"),
        create("new-2", "See the gallery"),
      ],
      reply: "Two on the map.",
    }),
  ]);

  await say(page, "Post the parcel, then see the gallery");
  await expect(page.getByText("2 missions on the map.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeHidden();
  await expect(bar(page)).toHaveValue("");

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone")).toBeVisible();
});

test("a question, a tap on an answer, then the mission", async ({
  page,
}, info) => {
  await signIn(page, info);
  await queueCommands(page, [
    proposal({
      question: "Where does the ladder go back?",
      options: ["Community garden", "Harbour gallery"],
    }),
    proposal({
      commands: [create("new-1", "Return the ladder")],
    }),
  ]);

  await say(page, "Return the ladder");
  const answers = page.getByRole("group", { name: "Answers" });
  await expect(page.getByText("Where does the ladder go back?")).toBeVisible();
  await expect(
    answers.getByRole("button", { name: "Harbour gallery" }),
  ).toBeVisible();
  await expectAccessible(page);

  await answers.getByRole("button", { name: "Harbour gallery" }).click();
  // On a phone the field would open the keyboard, over the map.
  await expect(
    info.project.name === "iphone"
      ? page.getByRole("button", { name: "Talk to Blip" })
      : bar(page),
  ).toBeFocused();
  await expect(page.getByText("On the map.", { exact: true })).toBeVisible();
});

test("an open question closes with its X button, and Escape closes it too", async ({
  page,
}, info) => {
  await signIn(page, info);
  await queueCommands(page, [
    proposal({
      question: "Where does the ladder go back?",
      options: ["Harbour gallery"],
    }),
    proposal({
      question: "Where is it now?",
      options: ["Dock"],
    }),
  ]);
  const answers = page.getByRole("group", { name: "Answers" });

  await say(page, "Return the ladder");
  await expect(
    answers.getByRole("button", { name: "Harbour gallery" }),
  ).toBeVisible();
  await answers.getByRole("button", { name: "Close" }).click();
  await expect(answers).toBeHidden();
  await expect(page.getByText("Where does the ladder go back?")).toBeHidden();

  await say(page, "Return the ladder");
  await expect(answers.getByRole("button", { name: "Dock" })).toBeVisible();
  await bar(page).press("Escape");
  await expect(answers).toBeHidden();
});

test("a delete asks first, and Keep it changes nothing", async ({
  page,
}, info) => {
  await signIn(page, info);
  await queueCommands(page, [
    proposal({
      commands: [
        { name: "delete_mission", args: { mission_id: POST_THE_PARCEL } },
      ],
    }),
  ]);

  await say(page, "Delete the parcel");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Undone")).toHaveCount(0);
  // The words stayed, and the mission is still on the device.
  await expect(bar(page)).toHaveValue("Delete the parcel");
  // The mock keeps its missions in sessionStorage, after every answer of the API.
  const ids = await page.evaluate(
    () =>
      (
        JSON.parse(sessionStorage.getItem("blip.mock.state") ?? "{}") as {
          missions?: { id: string }[];
        }
      ).missions?.map(({ id }) => id) ?? [],
  );
  expect(ids).toContain(POST_THE_PARCEL);
});

test("an answer that fails leaves the words in the field", async ({
  page,
}, info) => {
  await signIn(page, info);
  await page.evaluate(
    (key) =>
      sessionStorage.setItem(key, JSON.stringify([{ status: 500, body: {} }])),
    QUEUE.command,
  );

  await say(page, "Post the parcel tomorrow");
  await expect(
    page.getByText("That didn't go through. Your words are still here."),
  ).toBeVisible();
  await expect(bar(page)).toHaveValue("Post the parcel tomorrow");
});

test("with AI off, the bar is disabled and no AI request is sent", async ({
  page,
}, info) => {
  await signIn(page, info);
  await page.evaluate(() => localStorage.setItem("blip.ai-on", "false"));
  await page.reload();
  await queueCommands(page, [proposal({ reply: "Should not be used." })]);

  await expect(bar(page)).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Talk to Blip" }),
  ).toBeDisabled();
  await expect(
    page.getByText(
      "Blip's AI is off. Turn it on in settings, or add missions by form.",
    ),
  ).toBeVisible();
  const addByForm = await page
    .getByRole("link", { name: "Add by form" })
    .boundingBox();
  expect(addByForm?.height).toBeGreaterThanOrEqual(48);
  await page.getByRole("link", { name: "Add by form" }).click();
  await expect(page).toHaveURL(/\/missions\/new/);
  await page.goBack();
  await expectAccessible(page);
  // The queued answer is still there, so no request reached the mock server.
  const left = await page.evaluate(
    (key) => sessionStorage.getItem(key),
    QUEUE.command,
  );
  expect(JSON.parse(left ?? "[]")).toHaveLength(1);
});

test("the bar and the mic are the largest controls, at least 56 and 48 px high", async ({
  page,
}, info) => {
  await signIn(page, info);

  const mic = await page
    .getByRole("button", { name: "Talk to Blip" })
    .boundingBox();
  expect(mic?.height).toBeGreaterThanOrEqual(48);
  const bar = await page.locator("form.bar").boundingBox();
  expect(bar?.height).toBeGreaterThanOrEqual(56);

  const others = await page
    .locator("button:visible, input:visible")
    .evaluateAll((elements) =>
      elements
        // A marker is part of the map. Its target is larger than its picture.
        .filter((el) => !el.closest(".bar, .mk-wrap"))
        .map((el) => ({
          name: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? "",
          height: el.getBoundingClientRect().height,
        })),
    );
  for (const other of others) {
    expect(other.height, other.name).toBeLessThanOrEqual(mic?.height ?? 48);
  }
});

test("a long reply is six lines high and scrolls, and a change with no reply says what it did", async ({
  page,
}, info) => {
  await signIn(page, info);
  const reply =
    "Ferry at 6:40, then the stall after it, then the gallery by the harbour road, and the parcel office before it shuts for the day, so keep the bag with you. Then walk back along the water to the old town, past the market, and check the post box by the bakery before the last bus leaves, because the parcel must go out today and the office keeps no late hours at all.";
  await queueCommands(page, [
    proposal({ reply }),
    proposal({
      commands: [
        {
          name: "update_mission",
          args: { mission_id: POST_THE_PARCEL, title: "Post the parcel today" },
        },
      ],
    }),
  ]);

  await say(page, "Tell me the plan");
  const brief = page.locator("p.brief");
  await expect(brief).toContainText("Ferry at 6:40");
  const shape = await brief.evaluate((el) => {
    const style = getComputedStyle(el);
    const padding =
      parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
    return {
      height: el.getBoundingClientRect().height,
      line: parseFloat(style.lineHeight),
      padding,
      client: el.clientHeight,
      scroll: el.scrollHeight,
    };
  });
  // Six lines of text, the padding included, and the rest scrolls.
  expect(
    Math.abs(shape.height - (6 * shape.line + shape.padding)),
  ).toBeLessThanOrEqual(2);
  expect(shape.scroll).toBeGreaterThan(shape.client);

  await say(page, "Post the parcel today");
  await expect(
    page.getByText("Post the parcel today saved", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
});

test("a change of several missions says what changes, and needs a yes", async ({
  page,
}, info) => {
  await signIn(page, info);
  await queueCommands(page, [
    proposal({
      commands: [
        {
          name: "update_mission",
          args: {
            mission_id: POST_THE_PARCEL,
            window_start: "16:00",
            window_end: "17:00",
          },
        },
        {
          name: "update_mission",
          args: {
            mission_id: "20000000-0000-4000-8000-000000000008",
            title: "See the harbour at sunset",
          },
        },
      ],
      reply: "Both moved.",
    }),
  ]);
  await say(page, "Move the parcel to four, and the viewpoint to sunset");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Change 2 missions?");
  await expect(
    dialog.getByRole("listitem").filter({ hasText: "Post the parcel" }),
  ).toContainText("From: 4:00 PM, To: 5:00 PM");
  await expect(
    dialog.getByRole("listitem").filter({ hasText: "harbour viewpoint" }),
  ).toContainText("What: See the harbour at sunset");
  await expectAccessible(page);
  await page.screenshot({ path: info.outputPath("change.jpg"), type: "jpeg" });

  // A no keeps everything, the words too.
  await dialog.getByRole("button", { name: "No" }).click();
  await expect(bar(page)).toHaveValue(/^Move the parcel/);
  await expect(page.getByText("Both moved.")).toBeHidden();
});
