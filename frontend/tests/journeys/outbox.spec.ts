import { expect, test, type Page, type TestInfo } from "@playwright/test";

import {
  expectAccessible,
  quietConsole,
  setSampleTime,
  setServerDown,
  signIn,
} from "../helpers/app";

declare global {
  interface Window {
    /** Answers that this test has thrown away. */
    lostAnswers?: number;
  }
}

const FERRY = "Catch the ferry";
const FERRY_URL = "/missions/20000000-0000-4000-8000-000000000001";

/** What the mock server of this tab has done, oldest first. */
const arrived = (page: Page) =>
  page.evaluate(() => {
    const { events, missions } = JSON.parse(
      sessionStorage.getItem("blip.mock.state") ?? "",
    ) as {
      events: {
        event: { verb: string; mission: string; command_id: string };
        response: { body: { title?: string } | null };
      }[];
      missions: { id: string; title: string }[];
    };
    return events.map(({ event, response }) => ({
      command_id: event.command_id,
      what: `${event.verb} ${
        response.body?.title ??
        missions.find(({ id }) => id === event.mission)?.title
      }`,
    }));
  });
const whatArrived = async (page: Page) =>
  (await arrived(page)).map(({ what }) => what);

const waiting = (page: Page, count: number) =>
  expect(
    page
      .getByRole("status")
      .filter({
        hasText:
          count === 1
            ? "1 change will be sent."
            : `${count} changes will be sent.`,
      })
      .first(),
  ).toBeVisible();
const nothingWaits = (page: Page) =>
  expect(page.getByText(/changes? will be sent\./)).toBeHidden();

const notice = (page: Page) => page.locator("[data-sonner-toast]").first();

async function addMission(page: Page, title: string) {
  await page.getByRole("link", { name: "Add by form" }).click();
  await page.getByLabel("What", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Save mission" }).click();
  await expect(page.getByRole("region", { name: title })).toBeVisible();
  await page
    .getByRole("region", { name: title })
    .getByRole("link", { name: "Close" })
    .click();
  await expect(page).toHaveURL("/");
}

/** Opened once with a network, so that it opens without one too. */
async function open(page: Page, info: TestInfo) {
  await setSampleTime(page);
  await signIn(page, info);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

/**
 * Into the tunnel. Opened again there, because an answer that was still on its
 * way would tell the app that all is well. The server is off as well: while a
 * page is loaded again, Chromium says for a moment that there is a network.
 */
async function goOffline(...pages: Page[]) {
  for (const page of pages) await setServerDown(page, true);
  await pages[0].context().setOffline(true);
  for (const page of pages) {
    await page.reload();
    await expect(page.getByText("Offline.")).toBeVisible();
  }
}

async function goOnline(...pages: Page[]) {
  for (const page of pages) await setServerDown(page, false);
  await pages[0].context().setOffline(false);
}

test("ten changes in a tunnel arrive once and in order, although an answer is lost and the app is closed", async ({
  page,
}, info) => {
  test.slow();
  await open(page, info);
  await goOffline(page);

  const expected = ["completed Catch the ferry"];
  await test.step("everything is on the map at once", async () => {
    await page.goto(FERRY_URL).catch(() => undefined);
    const ferry = page.getByRole("region", { name: FERRY });
    await ferry.getByRole("button", { name: /^Done/ }).click();
    await expect(ferry.getByRole("status")).toHaveText("Done");
    await ferry.getByRole("link", { name: "Close" }).click();
    for (let number = 1; number <= 8; number++) {
      await addMission(page, `Errand ${number}`);
      expected.push(`created Errand ${number}`);
    }
    await waiting(page, 9);
    await expectAccessible(page);
    await page.getByRole("link", { name: "Add by form" }).click();
    await page.getByLabel("What", { exact: true }).fill("Errand 9");
    await page.getByRole("button", { name: "Save mission" }).click();
    const last = page.getByRole("region", { name: "Errand 9" });
    await last.getByRole("button", { name: "Delete" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete" })
      .click();
    await waiting(page, 11);
    expected.push("created Errand 9", "deleted undefined");
  });

  await test.step("a closed app opens with them, still without a network", async () => {
    await page.reload();
    await waiting(page, 11);
    await page.goto("/missions").catch(() => undefined);
    const list = page.getByRole("region", { name: "Missions" }).first();
    await expect(list.getByText("Errand 1", { exact: true })).toBeVisible();
    await expect(list.getByText("Errand 8", { exact: true })).toBeVisible();
    await expect(list.getByText("Errand 9", { exact: true })).toBeHidden();
    expect(await arrived(page)).toEqual([]);
  });

  await test.step("the first answer is lost, and the app is closed while it sends", async () => {
    await page.evaluate(() => {
      const send = window.fetch;
      let writes = 0;
      window.fetch = async (input, init) => {
        const answer = await send(input, init);
        if (!new Headers(init?.headers).has("Blip-Command-Id")) return answer;
        writes++;
        if (writes === 1) {
          window.lostAnswers = 1;
          throw new TypeError("Lost on the way");
        }
        if (writes === 6) return new Promise<Response>(() => {});
        return answer;
      };
    });
    await goOnline(page);
    // Now the server has the first one, and the app doesn't know it.
    await expect.poll(() => page.evaluate(() => window.lostAnswers)).toBe(1);
    // What the phone says when it changes from one network to another. The first
    // is sent again, then the others. The sixth try never ends.
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect.poll(() => whatArrived(page)).toEqual(expected.slice(0, 5));
    await page.reload();
    await expect.poll(() => whatArrived(page)).toEqual(expected);
    await nothingWaits(page);
    const commands = (await arrived(page)).map(({ command_id }) => command_id);
    expect(new Set(commands).size).toBe(commands.length);
  });

  await test.step("nothing is sent again later", async () => {
    await page.reload();
    await expect(page.getByRole("region", { name: "Map" })).toBeVisible();
    await nothingWaits(page);
    expect(await whatArrived(page)).toEqual(expected);
  });
});

test("a change that the server refuses goes away, and a notice says so until it is read", async ({
  page,
}, info) => {
  await open(page, info);
  await page.goto(FERRY_URL);
  const ferry = page.getByRole("region", { name: FERRY });
  await expect(ferry).toBeVisible();
  await goOffline(page);
  await ferry.getByRole("button", { name: /^Done/ }).click();
  await waiting(page, 1);
  await ferry.getByRole("link", { name: "Close" }).click();
  await addMission(page, "Errand");
  await waiting(page, 2);

  // Someone else deletes the ferry in the meantime. Done before the page and
  // its mock server start, or the server of the old page would bring it back.
  await page.addInitScript(() => {
    const key = "blip.mock.state";
    const state = JSON.parse(sessionStorage.getItem(key) ?? "") as {
      missions: { title: string }[];
    };
    state.missions = state.missions.filter(
      ({ title }) => title !== "Catch the ferry",
    );
    sessionStorage.setItem(key, JSON.stringify(state));
  });
  await page.reload();
  await waiting(page, 2);
  await goOnline(page);
  const words =
    'A change didn\'t go through and was taken back: finishing "Catch the ferry".';
  await expect(notice(page)).toContainText(words);
  await nothingWaits(page);
  expect(await whatArrived(page)).toEqual(["created Errand"]);
  await expectAccessible(page);

  await page.reload();
  await expect(notice(page)).toContainText(words);
  await notice(page).getByRole("button", { name: "Close" }).click();
  await expect(page.getByText(words)).toBeHidden();
  await page.reload();
  await expect(page.locator(".obj-tag")).toBeVisible();
  await expect(page.getByText(words)).toBeHidden();
});

test("two tabs show the same changes, and send nothing twice", async ({
  page,
  context,
}, info) => {
  await open(page, info);
  const other = await context.newPage();
  await setSampleTime(other);
  await other.goto(FERRY_URL);
  const ferry = other.getByRole("region", { name: FERRY });
  await expect(ferry).toBeVisible();
  await goOffline(page, other);

  await ferry.getByRole("button", { name: /^Done/ }).click();
  await waiting(page, 1);
  await addMission(page, "Errand");
  await waiting(other, 2);

  await goOnline(page, other);
  await nothingWaits(page);
  await nothingWaits(other);
  // Each tab has a mock server of its own, so count over both.
  const both = [...(await whatArrived(page)), ...(await whatArrived(other))];
  expect(both.toSorted()).toEqual([
    "completed Catch the ferry",
    "created Errand",
  ]);
});

test("undo of a waiting change leaves nothing to send", async ({
  page,
}, info) => {
  const quiet = quietConsole(page, [
    /Failed to load resource/,
    /Fetch API cannot load/,
  ]);
  await open(page, info);
  await page.goto(FERRY_URL);
  const ferry = page.getByRole("region", { name: FERRY });
  await expect(ferry.getByRole("button", { name: /^Done/ })).toBeVisible();
  await goOffline(page);
  await ferry.getByRole("button", { name: /^Done/ }).click();
  await waiting(page, 1);
  await notice(page).getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone")).toBeVisible();
  await nothingWaits(page);
  await expect(ferry.getByRole("button", { name: /^Start/ })).toBeVisible();
  await goOnline(page);
  await expect(page.getByText("Offline.")).toBeHidden();
  expect(await arrived(page)).toEqual([]);
  quiet();
});

test("signing out with changes that wait asks first, and then they are gone", async ({
  page,
}, info) => {
  await open(page, info);
  await page.goto(FERRY_URL);
  const ferry = page.getByRole("region", { name: FERRY });
  await expect(ferry).toBeVisible();
  // The server answers, but it takes no change.
  await page.evaluate(() => {
    const send = window.fetch;
    window.fetch = (input, init) =>
      new Headers(init?.headers).has("Blip-Command-Id")
        ? Promise.resolve(new Response("{}", { status: 503 }))
        : send(input, init);
  });
  await ferry.getByRole("button", { name: /^Done/ }).click();
  await waiting(page, 1);
  await ferry.getByRole("link", { name: "Close" }).click();
  if ((page.viewportSize()?.width ?? 0) < 1024)
    await page.getByRole("link", { name: "All missions" }).click();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("button", { name: /^Sign out/ }).click();
  const question = page.getByRole("alertdialog");
  await expect(question).toContainText(
    "1 change was not sent yet. Signing out throws it away.",
  );
  await expectAccessible(page);
  await question.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByLabel("Username")).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          const request = indexedDB.open("blip-outbox", 1);
          request.onsuccess = () => {
            const all = request.result
              .transaction("queues")
              .objectStore("queues")
              .count();
            all.onsuccess = () => resolve(all.result);
          };
        }),
    ),
  ).toBe(0);
});
