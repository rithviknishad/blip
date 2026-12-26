import { expect, test, type Page } from "@playwright/test";

import {
  expectAccessible,
  openPlaces,
  setServerDown,
  signIn,
} from "../helpers/app";

/** In the sheet: the board of a wide screen may name the gallery too. */
const places = (page: Page) =>
  page
    .getByRole("region", { name: "Places" })
    .getByRole("link", { name: "Harbour gallery" });
/** Drops the saved data, and what the page would still save when it is left. */
const forget = (page: Page, serverState: object = {}) =>
  page.evaluate((changes) => {
    const key = "blip.mock.state";
    const state = JSON.parse(sessionStorage.getItem(key) ?? "") as object;
    sessionStorage.setItem(key, JSON.stringify({ ...state, ...changes }));
    localStorage.removeItem("blip.queries");
    Storage.prototype.setItem = () => {};
  }, serverState);

test("a wrong password says so", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Blip" })).toBeVisible();
  await expectAccessible(page);
  await page.getByLabel("Username").fill("player");
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByText("That username and password don't match."),
  ).toBeVisible();
});

test("a deep link survives the sign-in", async ({ page }) => {
  await page.goto("/places");
  await page.getByLabel("Username").fill("player");
  await page.getByLabel("Password").fill("mock");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(places(page)).toBeVisible();
});

test("saved places open while the server is out of reach", async ({
  page,
}, info) => {
  await signIn(page, info);
  await openPlaces(page);
  await expect(places(page)).toBeVisible();
  await page.waitForFunction(() =>
    localStorage.getItem("blip.queries")?.includes("Harbour gallery"),
  );
  await setServerDown(page, true);
  // An expired access token must not sign anyone out here.
  await page.evaluate(() =>
    localStorage.setItem("blip.access", "mock-access.1.old"),
  );
  await page.reload();

  await expect(places(page)).toBeVisible();
  await expect(page.getByText("Can't reach Blip.")).toBeVisible();
  await expectAccessible(page);
  await places(page).click();
  await expect(page.getByRole("button", { name: "Delete" })).toBeDisabled();

  await setServerDown(page, false);
  await page.reload();
  await expect(page.getByRole("button", { name: "Delete" })).toBeEnabled();
  await expect(page.getByText("Can't reach Blip.")).toBeHidden();
});

test("nothing saved and no server: say it and offer another try", async ({
  page,
}, info) => {
  await signIn(page, info);
  await setServerDown(page, true);
  await forget(page);
  await page.goto("/places");
  await expect(page.getByText("Your places didn't load.")).toBeVisible();
  await expectAccessible(page);
  await setServerDown(page, false);
  await page
    .getByRole("region", { name: "Places" })
    .getByRole("button", { name: "Try again" })
    .click();
  await expect(places(page)).toBeVisible();
});

test("an empty place book says what to do", async ({ page }, info) => {
  await signIn(page, info);
  await forget(page, { places: [] });
  await page.goto("/places");
  await expect(page.getByText("No places yet")).toBeVisible();
  await expectAccessible(page);
});

test("a place that is gone says so", async ({ page }, info) => {
  await signIn(page, info);
  await page.goto("/places/10000000-0000-4000-8000-0000000000ff");
  await expect(page.getByText("This place is gone")).toBeVisible();
  await expectAccessible(page);
});

test.describe("I'm here", () => {
  test("offers the pin when the phone refuses", async ({ page }, info) => {
    await signIn(page, info);
    await page.goto("/places/new");
    await page.getByRole("button", { name: "I'm here" }).click();
    await expect(page.getByText("Blip can't see where you are.")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Drop a pin" }),
    ).toBeEnabled();
    await expectAccessible(page);
  });

  test("saves where the phone is", async ({ page, context }, info) => {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({
      latitude: 9.97,
      longitude: 76.26,
      accuracy: 12,
    });
    await signIn(page, info);
    await page.goto("/places/new");
    await page.getByLabel("Name", { exact: true }).fill("Right here");
    await page.getByRole("button", { name: "I'm here" }).click();
    await expect(
      page.getByText("Where you are, within about 12 m"),
    ).toBeVisible();
    await page.getByRole("button", { name: "Save place" }).click();
    await expect(page.getByText("Right here saved")).toBeVisible();
  });
});

test("the smallest phone fits every screen", async ({ page }, info) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signIn(page, info);
  for (const path of ["/", "/places", "/places/new"]) {
    await page.goto(path);
    await expect(page.getByRole("region", { name: "Map" })).toBeVisible();
    await expectAccessible(page);
  }
});

test("the saved spot is the one under the pin", async ({ page }, info) => {
  const config = (await (await page.request.get("/config.json")).json()) as {
    map_center: { latitude: number; longitude: number };
  };
  const spotOf = (name: string) =>
    page.evaluate((wanted) => {
      const { places } = JSON.parse(
        sessionStorage.getItem("blip.mock.state") ?? "",
      ) as { places: { name: string; latitude: number; longitude: number }[] };
      return places.find((place) => place.name === wanted);
    }, name);
  const save = async (name: string) => {
    // Sooner than the last notice goes away, so it must not lie on the button.
    // A trial waits until nothing covers the button, and does not click.
    const use = page.getByRole("button", { name: "Use this spot" });
    await use.click({ trial: true, timeout: 3000 });
    await use.click();
    await page.getByLabel("Name", { exact: true }).fill(name);
    await page.getByRole("button", { name: "Save place" }).click();
    await expect(page.getByText(`${name} saved`)).toBeVisible();
    return (await spotOf(name))!;
  };

  // Then the map jumps instead of flying.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page, info);
  await page.goto("/places/new");
  await page.getByRole("button", { name: "Drop a pin" }).click();
  const first = await save("Centre");
  // Four decimals are about 10 m.
  expect(first.latitude).toBeCloseTo(config.map_center.latitude, 4);
  expect(first.longitude).toBeCloseTo(config.map_center.longitude, 4);

  // Without a move, picking again must not shift the place.
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Move the pin" }).click();
  const same = await save("Same");
  expect(same.latitude).toBeCloseTo(first.latitude, 5);
  expect(same.longitude).toBeCloseTo(first.longitude, 5);

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Move the pin" }).click();
  await page.getByRole("region", { name: "Map" }).focus();
  await page.keyboard.press("ArrowRight");
  const east = await save("East");
  expect(east.longitude).toBeGreaterThan(first.longitude);
  expect(east.latitude).toBeCloseTo(first.latitude, 4);
});

test("the app opens without any network", async ({ page, context }, info) => {
  await signIn(page, info);
  await openPlaces(page);
  await expect(places(page)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await context.setOffline(true);
  await page.reload();
  await expect(places(page)).toBeVisible();
  await expect(
    page.getByText("Offline. Changes need a connection."),
  ).toBeVisible();
  await context.setOffline(false);
});

test("a sign-out in one tab empties the other tab too", async ({
  page,
  context,
}, info) => {
  await signIn(page, info);
  const other = await context.newPage();
  await other.goto("/missions");
  await expect(
    other.getByRole("region", { name: "Missions" }).first(),
  ).toBeVisible();

  await page.goto("/settings");
  await page.getByRole("button", { name: /^Sign out/ }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Sign out" })
    .click();
  await expect(page.getByLabel("Username")).toBeVisible();
  await expect(other.getByLabel("Username")).toBeVisible();

  // What a phone does with a tab that is left: nothing may be saved again.
  await other.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(
    await page.evaluate(() => localStorage.getItem("blip.queries")),
  ).toBeNull();
});
