import { expect, test } from "@playwright/test";

import {
  expectAccessible,
  setSampleTime,
  setServerDown,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

const FERRY = "/missions/20000000-0000-4000-8000-000000000001";

test("a sheet and the bar never say the same thing twice", async ({
  page,
}, info) => {
  await signIn(page, info);
  // From the first frame on: the bar must not flash behind the sheet.
  await page.addInitScript(() => {
    const seen = window as unknown as { twice: boolean; frames: number };
    seen.twice = false;
    seen.frames = 0;
    const look = () => {
      const notices = [...document.querySelectorAll("p[role=status]")].filter(
        (element) =>
          element.textContent?.includes("Can't reach Blip") &&
          element.checkVisibility(),
      );
      if (notices.length > 0) seen.frames++;
      if (notices.length > 1) seen.twice = true;
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await setServerDown(page, true);
  await page.goto("/places");
  await expect(page.getByText("Can't reach Blip.")).toBeVisible();
  await page.waitForFunction(
    () => (window as unknown as { frames: number }).frames > 20,
  );
  expect(
    await page.evaluate(() => (window as unknown as { twice: boolean }).twice),
  ).toBe(false);
});

test("on a phone the bar is there on the map and on a card, and under no sheet", async ({
  page,
}, info) => {
  await signIn(page, info);
  const phone = info.project.name === "iphone";
  for (const [path, visible] of [
    ["/", true],
    [FERRY, true],
    [`${FERRY}/edit`, !phone],
    ["/missions", !phone],
    ["/missions/new", !phone],
    ["/places", !phone],
    ["/places/new", !phone],
    ["/settings", !phone],
  ] as const) {
    await page.goto(path);
    // Hidden also means not loaded yet, so wait for the screen itself.
    await expect(page.getByRole("heading", { level: 1 })).toBeAttached();
    await expect(
      page.getByRole("textbox", { name: "Tell me what to do" }),
      path,
    ).toBeVisible({ visible });
    // The objective and the sheet stand side by side on a wide screen.
    if (visible && path !== "/" && path !== FERRY) {
      const sheet = await page.locator("[data-slot=hud-sheet]").boundingBox();
      const objective = await page.locator(".objective").boundingBox();
      expect(objective?.x, path).toBeGreaterThan(
        (sheet?.x ?? 0) + (sheet?.width ?? 0),
      );
    }
  }
});

test("nothing of the HUD is cut by a sheet, or lies under the hint for a pin", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await signIn(page, info);
  const line = page.locator(".objective p.brief");
  await expect(line).toBeVisible();
  await page.goto("/places/new");
  await expect(page.getByRole("heading", { name: "New place" })).toBeVisible();
  await expect(line).toBeVisible({ visible: info.project.name !== "iphone" });
  await expect(page.locator(".obj-tag")).toBeVisible();

  await page.getByRole("button", { name: "Drop a pin" }).click();
  await expect(
    page.getByRole("button", { name: "Use this spot" }),
  ).toBeVisible();
  await expect(page.locator(".obj-tag")).toBeHidden();
  await expect(line).toBeHidden();
  await page.getByRole("button", { name: "Use this spot" }).click();
  await expect(page.locator(".obj-tag")).toBeVisible();
});

test("the command bar stays in reach while a mission is open", async ({
  page,
}, info) => {
  await setSampleTime(page);
  await standInSampleWorld(page);
  await signIn(page, info);
  await page.goto(FERRY);
  const card = page.getByRole("region", { name: "Catch the ferry" });
  const bar = page.getByRole("textbox", { name: "Tell me what to do" });
  await expect(card).toBeVisible();
  await expect(bar).toBeVisible();

  await test.step("nothing lies over anything else", async () => {
    // A click at the middle reaches the thing itself, or something in it.
    for (const thing of [card, bar])
      expect(
        await thing.evaluate((element) => {
          const { left, top, width, height } = element.getBoundingClientRect();
          const hit = document.elementFromPoint(
            left + width / 2,
            top + height / 2,
          );
          return element.contains(hit);
        }),
      ).toBe(true);
    await expectAccessible(page);
  });

  await test.step("words that were typed survive a visit to a list", async () => {
    await bar.fill("Done with the ferry");
    await page.keyboard.press("Tab");
    await expect(card).toBeVisible();
    await card.getByRole("link", { name: "Edit" }).click();
    await expect(
      page.getByRole("heading", { name: "Edit mission" }),
    ).toBeVisible();
    await expect(bar).toBeVisible({ visible: info.project.name !== "iphone" });
    await page.getByRole("button", { name: "Back" }).click();
    await expect(card).toBeVisible();
    await expect(bar).toHaveValue("Done with the ferry");
  });
});
