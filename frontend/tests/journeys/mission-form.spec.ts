import { expect, test, type Page } from "@playwright/test";

import { expectAccessible, setSampleTime, signIn } from "../helpers/app";

/** The fields of the form, by the names they have on screen. */
const field = (page: Page, name: string) =>
  page.getByLabel(name, { exact: true });

/** Opens a new mission by its address. */
async function openNewMission(page: Page) {
  await page.goto("/missions/new");
  await expect(field(page, "What")).toBeVisible();
}

test("a mission from its first save to a roster edit", async ({
  page,
}, info) => {
  // Monday, so the roster's rows start on the right day.
  await setSampleTime(page);
  await signIn(page, info);
  let oneTimeUrl = "";
  let rosterUrl = "";

  await test.step("a one-time mission with a place and a time", async () => {
    await openNewMission(page);
    await expectAccessible(page);
    await field(page, "What").fill("Buy the stamps");
    await page.getByRole("radio", { name: "Chores" }).click();
    await page.getByRole("combobox", { name: "Where" }).click();
    await page.getByRole("option", { name: "Old town post office" }).click();
    await page.getByRole("radio", { name: "Once" }).click();
    await field(page, "When").fill("2026-12-28");
    await field(page, "From").fill("10:00");
    await field(page, "To").fill("11:00");
    await field(page, "Takes about").fill("15");
    await expectAccessible(page);
    await page.getByRole("button", { name: "Save mission" }).click();

    await expect(page.getByText("Buy the stamps saved")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "New mission" }),
    ).toBeHidden();
    await expect(page).toHaveURL(/\/missions\/[0-9a-f-]{36}$/);
    oneTimeUrl = new URL(page.url()).pathname;
  });

  await test.step("a roster with two days and a day off", async () => {
    await openNewMission(page);
    await field(page, "What").fill("Walk the dog");
    await page.getByRole("radio", { name: "Different every day" }).click();
    await page.getByRole("switch", { name: "Mon, on" }).click();
    await field(page, "Mon, from").fill("06:30");
    await field(page, "Mon, to").fill("07:00");
    await page.getByRole("switch", { name: "Tue, on" }).click();
    await field(page, "Tue, from").fill("06:45");
    await field(page, "Tue, to").fill("07:15");
    await expect(
      page.getByRole("switch", { name: "Wed, on" }),
    ).not.toBeChecked();
    await expect(field(page, "When")).toBeHidden();
    await page.getByRole("switch", { name: "Wed, on" }).click();
    await expect(field(page, "Wed, from")).toBeVisible();
    await page.getByRole("switch", { name: "Wed, on" }).click();
    await expect(page.getByRole("button", { name: "Wed, Off" })).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("button", { name: "Save mission" }).click();

    await expect(page.getByText("Walk the dog saved")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "New mission" }),
    ).toBeHidden();
    await expect(page).toHaveURL(/\/missions\/[0-9a-f-]{36}$/);
    rosterUrl = new URL(page.url()).pathname;
  });

  await test.step("both errors of the mockup at once", async () => {
    await openNewMission(page);
    await page.getByRole("button", { name: "Save mission" }).click();
    await expect(page.getByText("Give it a name.")).toBeVisible();
    await field(page, "When").fill("2026-12-28");
    await field(page, "Due").fill("2026-12-26");
    await page.getByRole("button", { name: "Save mission" }).click();
    await expect(
      page.getByText("The due date is before the start."),
    ).toBeVisible();
    await expect(page.getByText("Give it a name.")).toBeVisible();
    await expectAccessible(page);
  });

  await test.step("leave with changes, keep editing, then discard", async () => {
    await field(page, "What").fill("Half a thought");
    await page.getByRole("button", { name: "Close" }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog.getByText("Discard changes?")).toBeVisible();
    await expectAccessible(page);
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toBeHidden();
    await expect(field(page, "What")).toHaveValue("Half a thought");

    await page.getByRole("button", { name: "Close" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Discard" })
      .click();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("region", { name: "New mission" }),
    ).toBeHidden();
  });

  await test.step("edit one roster day", async () => {
    await page.goto(`${rosterUrl}/edit`);
    await expect(page.getByRole("switch", { name: "Tue, on" })).toBeChecked();
    await page.getByRole("switch", { name: "Tue, on" }).click();
    await expectAccessible(page);
    await page.getByRole("button", { name: "Save mission" }).click();
    await expect(page.getByText("Walk the dog saved")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Edit mission" }),
    ).toBeHidden();

    await page.goto(`${rosterUrl}/edit`);
    await expect(page.getByRole("switch", { name: "Mon, on" })).toBeChecked();
    await expect(field(page, "Mon, from")).toHaveValue("06:30");
    await expect(
      page.getByRole("switch", { name: "Tue, on" }),
    ).not.toBeChecked();
  });

  await test.step("the one-time mission keeps its place and time", async () => {
    await page.goto(`${oneTimeUrl}/edit`);
    await expect(field(page, "When")).toHaveValue("2026-12-28");
    await expect(field(page, "From")).toHaveValue("10:00");
    await expect(page.getByRole("combobox", { name: "Where" })).toHaveText(
      "Old town post office",
    );
  });
});

/** Every control is 44 px high, every input's text is 16 px, and the sheet fits. */
async function expectFitsSmallPhone(page: Page) {
  const small = await page.evaluate(() => {
    const form = document.querySelector("form")?.parentElement ?? null;
    const offenders = [
      ...document.querySelectorAll(
        "input, textarea, select, button, [role=radio], [role=switch], [role=combobox]",
      ),
    ]
      .filter((el) => el instanceof HTMLElement && el.offsetParent !== null)
      .map((el) => ({
        html: el.outerHTML.slice(0, 120),
        height: el.getBoundingClientRect().height,
        text: parseFloat(getComputedStyle(el).fontSize),
        field:
          el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement,
      }))
      .filter(({ height, text, field }) => height < 44 || (field && text < 16));
    return {
      offenders,
      bodyOverflow: form ? form.scrollWidth - form.clientWidth : 0,
    };
  });
  expect(small.offenders).toEqual([]);
  expect(small.bodyOverflow).toBeLessThanOrEqual(0);
}

test("the smallest phone fits every repeat", async ({ page }, info) => {
  await setSampleTime(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(page, info);
  await openNewMission(page);
  await expectAccessible(page);

  await test.step("once", async () => {
    await page.getByRole("radio", { name: "Once" }).click();
    await expectFitsSmallPhone(page);
  });

  await test.step("daily", async () => {
    await page.getByRole("radio", { name: "Daily" }).click();
    await expectFitsSmallPhone(page);
  });

  await test.step("weekly, with its day chips", async () => {
    await page.getByRole("radio", { name: "Weekly" }).click();
    await page.getByRole("button", { name: "Monday" }).click();
    await expectFitsSmallPhone(page);
  });

  await test.step("monthly", async () => {
    await page.getByRole("radio", { name: "Monthly" }).click();
    await expectFitsSmallPhone(page);
  });

  await test.step("a roster, with a row for each day", async () => {
    await page.getByRole("radio", { name: "Different every day" }).click();
    await page.getByRole("switch", { name: "Mon, on" }).click();
    await expectFitsSmallPhone(page);
    await expectAccessible(page);
  });
});
