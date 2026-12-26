import { expect, test } from "@playwright/test";

import {
  expectAccessible,
  setSampleTime,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

test("a mission from the list to undo", async ({ page }, info) => {
  // Directions open a map in a new tab. The test stays in the app.
  await page
    .context()
    .route("https://www.google.com/**", (route) => route.abort());
  // Monday, 6:20: the ferry leaves at 6:40. Each write gets its own minute.
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);

  const list = page.getByRole("region", { name: "Missions" });
  const ferry = page.getByRole("region", { name: "Catch the ferry" });
  const stall = page.getByRole("region", { name: "Open the market stall" });
  // Each notice has its own Undo, so the one of the step is named by its text.
  const undoOf = (notice: string) =>
    page
      .locator("[data-sonner-toast]", { hasText: notice })
      .getByRole("button", { name: "Undo" });

  await test.step("the list groups the day", async () => {
    await page.goto("/missions");
    await expect(
      list.getByRole("heading", { name: "Later today" }),
    ).toBeVisible();
    await expect(list.getByRole("heading", { name: "Locked" })).toBeVisible();
    await expect(
      list.getByRole("link", { name: /^Open the market stall/ }),
    ).toContainText('Finish "Catch the ferry" first');
    await expectAccessible(page);
  });

  await test.step("start the ferry, then finish it", async () => {
    await list.getByRole("link", { name: /^Catch the ferry/ }).click();
    await expect(
      ferry.getByRole("heading", { name: "Catch the ferry", level: 2 }),
    ).toBeFocused();
    await expect(ferry.getByRole("status")).toHaveText(/^Starts 6:40 AM$/);

    await ferry.getByRole("button", { name: /^Start/ }).click();
    await expect(page.getByText("Catch the ferry started")).toBeVisible();
    await expect(ferry.getByRole("status")).toHaveText(/^On the way/);
    await expect(ferry.getByRole("button", { name: /^Done/ })).toBeVisible();
    await expectAccessible(page);

    await setSampleTime(page, "2026-12-28T06:21");
    await ferry.getByRole("button", { name: /^Done/ }).click();
    await expect(
      page.getByText("Unlocked: Open the market stall"),
    ).toBeVisible();
  });

  await test.step("the stall says when it starts", async () => {
    // Back inside the app, so the notice with its Undo is still on screen.
    await page.goBack();
    await list.getByRole("link", { name: /^Open the market stall/ }).click();
    await expect(stall.getByRole("status")).toHaveText(/^Starts 9:00 AM$/);
  });

  await test.step("undo the completion: the stall is locked again", async () => {
    // The clock stays: a notice measures its own time with it, and would leave
    // at once when it jumps by a minute.
    await undoOf("Unlocked: Open the market stall").click();
    await expect(
      page.getByText("Undone", { exact: true }).last(),
    ).toBeVisible();
    await expect(stall.getByRole("status")).toHaveText(
      'Finish "Catch the ferry" first',
    );
    await expectAccessible(page);

    await stall.getByRole("button", { name: "Go to Catch the ferry" }).click();
    await expect(
      ferry.getByRole("heading", { name: "Catch the ferry", level: 2 }),
    ).toBeVisible();
  });

  await test.step("skip the stall, then delete it after a yes, then undo", async () => {
    // The ferry is still on the way: only the stall, which waits, can be skipped.
    await page.goBack();
    await setSampleTime(page, "2026-12-28T06:23");
    await stall.getByRole("button", { name: /^Skip/ }).click();
    await expect(page.getByText("Open the market stall skipped")).toBeVisible();

    const dialog = page.getByRole("alertdialog");
    await stall.getByRole("button", { name: "Delete" }).click();
    await expect(dialog).toContainText("Open the market stall");
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Keep it" }).click();
    await expect(dialog).toBeHidden();
    await expect(stall).toBeVisible();

    await setSampleTime(page, "2026-12-28T06:24");
    await stall.getByRole("button", { name: "Delete" }).click();
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page.getByText("Open the market stall deleted")).toBeVisible();
    await expect(stall).toBeHidden();

    await undoOf("Open the market stall deleted").click();
    // Back to the stall without a reload, so the undo has finished when it shows.
    await page.goBack();
    await expect(stall).toBeVisible();
    await expect(stall.getByRole("status")).toHaveText("Skipped");
  });
});

test("a long title is cut, not scrolled, and a quick second tap does not finish", async ({
  page,
}, info) => {
  const LONG =
    "Take the whole family to the new photography exhibition at the harbour gallery";
  await page
    .context()
    .route("https://www.google.com/**", (route) => route.abort());
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await page.goto("/missions");

  await test.step("a long blocker title fits the card", async () => {
    // The sample has no long title. The mock's saved state is changed before the
    // app starts, because a request that is still running would write it back.
    await expect(
      page
        .getByRole("region", { name: "Missions" })
        .getByRole("heading", { name: "Locked" }),
    ).toBeVisible();
    await page.addInitScript((title) => {
      const state = JSON.parse(
        sessionStorage.getItem("blip.mock.state") ?? "{}",
      );
      const ferry = state.missions?.find(
        (mission: { id: string }) =>
          mission.id === "20000000-0000-4000-8000-000000000001",
      );
      if (!ferry) return;
      ferry.title = title;
      sessionStorage.setItem("blip.mock.state", JSON.stringify(state));
    }, LONG);
    await page.goto("/missions/20000000-0000-4000-8000-000000000002");
    const go = page.getByRole("button", { name: `Go to ${LONG}` });
    await expect(go).toBeVisible();
    const card = page.locator("section.card");
    const cardBox = await card.boundingBox();
    const goBox = await go.boundingBox();
    expect(
      goBox && cardBox && goBox.x + goBox.width <= cardBox.x + cardBox.width,
    ).toBe(true);
    await expectAccessible(page);
  });

  await test.step("a second tap on Start does not finish the ferry", async () => {
    await page.goto("/missions/20000000-0000-4000-8000-000000000001");
    const ferry = page.getByRole("region", { name: LONG });
    await setSampleTime(page, "2026-12-28T06:30");
    await ferry.getByRole("button", { name: /^Start/ }).dblclick();
    await expect(ferry.getByRole("status")).toHaveText(/^On the way/);
    await expect(page.getByText(`${LONG} done`)).toBeHidden();
  });
});
