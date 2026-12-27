import { expect, test, type Page, type TestInfo } from "@playwright/test";

import {
  expectAccessible,
  setSampleTime,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 1024;
const title = (page: Page) => page.locator(".chapter-title");
const missionPath = (n: number) =>
  `/missions/20000000-0000-4000-8000-0000000000${n}`;
const [STRING, JETTY] = [21, 22];
const FESTIVAL = "/chapters/a0000000-0000-4000-8000-000000000001";

/** Signs in to the sample world, on the morning on which its chapter begins. */
async function openFestival(page: Page, info: TestInfo, local?: string) {
  await setSampleTime(page, local);
  await page.addInitScript(() =>
    sessionStorage.setItem("blip.mock.chapter", "1"),
  );
  await signIn(page, info, "chapter");
}

/** A tap ends the title, wherever it lands. */
async function skipTitle(page: Page) {
  await expect(title(page)).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("pointerdown")));
  await expect(title(page)).toHaveCount(0);
}

/** From the map to the list of chapters, the way a user goes. */
async function openChapters(page: Page) {
  const chapters = page.getByRole("link", { name: "Chapters", exact: true });
  if (isPhone(page) && !(await chapters.isVisible()))
    await page.getByRole("link", { name: "All missions" }).click();
  await chapters.click();
  await expect(
    page.getByRole("heading", { name: "Chapters", exact: true }),
  ).toBeVisible();
}

test("a chapter begins with its title, and the map goes there @mock", async ({
  page,
}, info) => {
  await standInSampleWorld(page);
  await openFestival(page, info);
  await expect(title(page)).toContainText("Chapter 1");
  await expect(title(page)).toContainText("Lantern festival");
  await expect(title(page)).toContainText("28 – 30 December");
  // It holds nothing up: what is under it takes the tap, and the title goes.
  const under = isPhone(page) ? "All missions" : "Settings";
  await page.getByRole("link", { name: under }).click();
  await expect(title(page)).toHaveCount(0);
  await expect(
    page.getByRole("heading", {
      name: isPhone(page) ? "Missions" : "Settings",
    }),
  ).toBeVisible();

  // What is left of the chapter comes before the rest of the day.
  await page.goto(isPhone(page) ? "/missions" : "/");
  const groups = page.locator("h2.group");
  await expect(groups.first()).toContainText("Lantern festival");
  await expect(groups.first()).toContainText("0 of 3 done");
  await expect(groups.nth(1)).toHaveText("Now");
  // Once on this device is enough. The check looks for longer than a title needs.
  await expectAccessible(page);
  await expect(title(page)).toHaveCount(0);
});

test("others step back on the map, unless they can't wait @mock", async ({
  page,
}, info) => {
  await openFestival(page, info);
  await skipTitle(page);
  const pin = (letter: string) =>
    page.locator(".mk-wrap").filter({ hasText: letter });
  // The viewpoint can wait. The ferry leaves in 20 minutes.
  await expect(pin("F")).toHaveClass(/back/);
  await expect(pin("C").first()).not.toHaveClass(/back/);
  await expect(pin("H")).not.toHaveClass(/back/);
  // Whoever is chosen comes to the front.
  await page.goto("/missions/20000000-0000-4000-8000-000000000006");
  await expect(page.locator(".mk-wrap.sel")).toHaveCount(1);
  await expect(page.locator(".mk-wrap.sel")).not.toHaveClass(/back/);
});

test("a list is ticked, grows, and reminds at the start @mock", async ({
  page,
}, info) => {
  await openFestival(page, info, "2026-12-28T16:20");
  await skipTitle(page);
  await page.goto(FESTIVAL);
  const list = page.getByRole("region", { name: "Checklist" });
  await expect(list).toContainText("2 left");
  await list.getByRole("checkbox", { name: "Warm jacket" }).click();
  await expect(list).toContainText("1 left");
  await list.getByLabel("Add an item").first().fill("Torch");
  await page.keyboard.press("Enter");
  await expect(list.getByRole("checkbox", { name: "Torch" })).toBeVisible();
  await expect(list.getByRole("textbox")).toHaveValue("");
  // The same thing twice is refused, and stays in the field.
  await list.getByRole("textbox").fill("torch");
  await page.keyboard.press("Enter");
  await expect(page.getByText("This is on the list already.")).toBeVisible();
  await expect(list.getByRole("textbox")).toHaveValue("torch");
  await expectAccessible(page);

  await page.goto(missionPath(STRING));
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.locator(".banner")).toBeVisible();
  await page.goto(missionPath(JETTY));
  const card = page.getByRole("region", { name: "Hang lanterns at the jetty" });
  await expect(
    card.getByRole("link", { name: "Lantern festival" }),
  ).toBeVisible();
  await card.getByRole("checkbox", { name: "Scissors" }).click();
  await expect(card).toContainText("1 left");
  // It says what is missing, and starts all the same. The buttons take no tap in the
  // first moment after a change, and the clock of this test stands still.
  await setSampleTime(page, "2026-12-28T16:21");
  await card.getByRole("button", { name: "Start" }).click();
  await expect(
    page.getByText(
      "Started. Not ticked: Step ladder, Camera with a full battery, Torch",
    ),
  ).toBeVisible();
  await expect(card.getByRole("status")).toContainText("On the way");
  await expectAccessible(page);
});

test("a chapter ends with what it came to", async ({ page }, info) => {
  await openFestival(page, info, "2026-12-28T16:20");
  await skipTitle(page);
  const sheet = page.locator("[data-slot=hud-sheet]");
  /** From the list of a phone, or from the board of a wide screen. */
  const open = async (mission: string) => {
    await page.goto(isPhone(page) ? "/missions" : "/");
    await page
      .getByRole("listitem")
      .getByRole("link", { name: new RegExp(`^${mission}`) })
      .click();
    return page.getByRole("region", { name: mission });
  };
  const finish = async (mission: string) => {
    const card = await open(mission);
    await card.getByRole("button", { name: "Done" }).click();
    await expect(page.locator(".banner")).toBeVisible();
    await expect(page.locator(".banner")).toHaveCount(0);
  };
  await finish("Buy string for the lanterns");
  await finish("Hang lanterns at the jetty");
  // An optional one may be left out.
  const nets = await open("Sketch the fishing nets");
  await nets.getByRole("button", { name: "Skip" }).click();
  await expect(nets.getByRole("status")).toContainText("Skipped");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await setSampleTime(page, "2026-12-30T19:20");
  await finish("Watch the light show");
  const summary = page.getByRole("dialog", { name: "Lantern festival" });
  await expect(summary).toContainText("Chapter complete");
  await expect(summary).toContainText("3 of 3");
  await expect(summary).toContainText("0 of 1");
  await expect(summary).toContainText("Points70");
  await expect(summary).toContainText("Skipped: Sketch the fishing nets");
  // The notice with the way back is not covered, and covers nothing.
  const notice = page.locator("[data-sonner-toast]").first();
  await expect(notice).toContainText("Watch the light show done");
  await expect
    .poll(async () => {
      const [over, under] = [
        await summary.boundingBox(),
        await notice.boundingBox(),
      ];
      return !!over && !!under && over.y + over.height <= under.y;
    })
    .toBe(true);
  await expectAccessible(page);
  await summary.getByRole("button", { name: "Close" }).click();
  await expect(summary).toHaveCount(0);

  // It stays, with its summary, and the rest of the day has the map again.
  await page.goto(isPhone(page) ? "/missions" : "/");
  await openChapters(page);
  await expect(page.getByRole("heading", { name: "Finished" })).toBeVisible();
  await sheet.getByRole("link", { name: /Lantern festival/ }).click();
  await expect(page.getByText("Missions done")).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
});

test("a chapter by form, with a mission in it @mock", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await signIn(page, info);
  await openChapters(page);
  await expect(page.getByText("No chapters yet")).toBeVisible();
  await expectAccessible(page);
  await page.getByRole("link", { name: "New chapter" }).click();
  await page.getByRole("button", { name: "Save chapter" }).click();
  await expect(page.getByText("Give it a name.")).toBeVisible();

  await page.getByLabel("What", { exact: true }).fill("Exam month");
  await page.getByRole("textbox", { name: "Last day" }).fill("2027-01-20");
  const item = page.getByRole("textbox", { name: "Checklist" });
  await item.fill("Calculator");
  await item.press("Enter");
  // What was typed and not added is not lost.
  await item.fill("Water");
  await page.getByRole("button", { name: "Save chapter" }).click();
  await expect(title(page)).toContainText("Exam month");
  await skipTitle(page);
  await expect(page.getByRole("heading", { name: "Exam month" })).toBeVisible();
  await expect(page.getByRole("checkbox")).toHaveCount(2);

  await page.getByRole("link", { name: "Add a mission" }).click();
  await expect(page.getByRole("combobox", { name: "Chapter" })).toContainText(
    "Exam month",
  );
  await page.getByLabel("What", { exact: true }).fill("Learn the formulas");
  await page.getByRole("switch", { name: "Optional" }).click();
  await expectAccessible(page);
  await page.getByRole("button", { name: "Save mission" }).click();
  // Back to the chapter, because there is more than one to add.
  const row = page
    .locator("[data-slot=hud-sheet]")
    .getByRole("link", { name: /Learn the formulas/ });
  await expect(row).toContainText("Optional. Any time");
});

test("a chapter moves with its missions, and back @mock", async ({
  page,
}, info) => {
  await openFestival(page, info);
  await skipTitle(page);
  await page.goto(FESTIVAL);
  const day = (name: string) =>
    page.locator("[data-slot=hud-sheet]").getByRole("heading", { name });
  await expect(day("Today")).toBeVisible();
  await page.getByRole("link", { name: "Edit", exact: true }).click();
  await page.getByLabel("First day").fill("2026-12-29");
  // A trip that begins later also ends later.
  await expect(page.getByRole("textbox", { name: "Last day" })).toHaveValue(
    "2026-12-31",
  );
  await expect(
    page.getByRole("switch", { name: "Move its missions along" }),
  ).toBeChecked();
  await page.getByRole("button", { name: "Save chapter" }).click();
  await expect(page.getByText(/29 – 31 December/)).toBeVisible();
  await expect(day("Tomorrow")).toBeVisible();
  await expect(day("Thursday")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText(/28 – 30 December/)).toBeVisible();
  await expect(day("Today")).toBeVisible();
});

test("a chapter goes with its missions, or without @mock", async ({
  page,
}, info) => {
  await openFestival(page, info);
  await skipTitle(page);
  await page.goto(FESTIVAL);
  await page.getByRole("button", { name: "Delete" }).click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText("Its missions stay, without a chapter.");
  await question
    .getByRole("switch", { name: "Delete its 4 missions too" })
    .click();
  await expect(question).toContainText("Its missions are deleted too.");
  await expectAccessible(page);
  await question.getByRole("button", { name: "Delete chapter" }).click();
  await expect(page.getByText("No chapters yet")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("link", { name: /Lantern festival/ }).click();
  await expect(page.getByText(/in focus, 0 of 3 done/)).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Watch the light show/ }),
  ).toBeVisible();
});

test("a tick without a network is sent later @mock", async ({ page }, info) => {
  await openFestival(page, info);
  await skipTitle(page);
  await page.goto(FESTIVAL);
  const jacket = page.getByRole("checkbox", { name: "Warm jacket" });
  await expect(jacket).toBeVisible();
  await page.context().setOffline(true);
  // The whole row is the target, not only its box.
  await page.getByText("Warm jacket", { exact: true }).click();
  await expect(jacket).toBeChecked();
  await expect(page.getByText("1 change will be sent.")).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.getByText("1 change will be sent.")).toHaveCount(0);
  await page.reload();
  await expect(jacket).toBeChecked();
});
