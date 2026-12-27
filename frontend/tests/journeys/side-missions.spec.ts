import { expect, test, type Page } from "@playwright/test";

import sampleWorld from "../../../docs/contracts/sample-world.json" with { type: "json" };
import {
  expectAccessible,
  markers,
  quietConsole,
  setSampleTime,
  settledMap,
  signIn,
  standInSampleWorld,
} from "../helpers/app";

const GARDEN = "10000000-0000-4000-8000-000000000005";
const FREE = "I have an hour free. What now?";
/** Monday afternoon: the garden has nothing to do, and the ferry is gone. */
const AFTERNOON = "2026-12-28T15:00";

interface MockState {
  events: { event: { source: string; verb: string } }[];
  missions: { title: string; kind: string; place: string | null }[];
  places: { id: string; name: string }[];
}
/** The mock server keeps everything in sessionStorage. */
const saved = (page: Page) =>
  page.evaluate(
    () =>
      JSON.parse(
        sessionStorage.getItem("blip.mock.state") ?? "{}",
      ) as MockState,
  );

/** The next answers of a route of the AI, first one first. */
const queue = (page: Page, route: "command" | "suggest", ...bodies: object[]) =>
  page.evaluate(([key, list]) => sessionStorage.setItem(key, list), [
    `blip.mock.ai.${route}`,
    JSON.stringify(bodies.map((body) => ({ status: 200, body }))),
  ] as const);
const freeTime = (patch: object = {}) => ({
  commands: [],
  reply: "The afternoon is yours.",
  question: null,
  options: [],
  mission_id: null,
  free_minutes: 60,
  ...patch,
});

const ideas = (page: Page) => markers(page).filter({ hasText: "?" });
const titles = (page: Page) =>
  page
    .getByRole("navigation", { name: "Side missions nearby" })
    .getByRole("button");
const card = (page: Page) => page.locator(".card");
const bar = (page: Page) =>
  page.getByRole("textbox", { name: "Tell me what to do" });

async function ask(page: Page, text = FREE) {
  await bar(page).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

async function start(page: Page, info: Parameters<typeof signIn>[1]) {
  await setSampleTime(page, AFTERNOON);
  await standInSampleWorld(page);
  await signIn(page, info);
  await expect(markers(page).first()).toBeVisible();
}

test("I ask, see them on the map, add one, and undo", async ({
  page,
}, info) => {
  const expectQuiet = quietConsole(page);
  await start(page, info);
  const before = await markers(page).count();
  await queue(page, "command", freeTime());
  await ask(page);

  // Nothing is saved: they are only offers.
  await expect(ideas(page)).toHaveCount(3);
  await expect(
    page.getByText(/^3 side missions nearby\. The closest/),
  ).toBeVisible();
  await expect(titles(page).first()).toHaveText(
    "Take a walk to Community garden",
  );
  expect((await saved(page)).events).toEqual([]);

  // A tap opens a small card with two buttons.
  await ideas(page).first().click();
  await expect(card(page)).toContainText("Close enough for a short walk.");
  await expect(card(page)).toContainText(/\d+ m away/);
  await expectAccessible(page);

  const title = await card(page).getByRole("heading").innerText();
  await card(page).getByRole("button", { name: "Add" }).click();
  await expect(card(page)).toBeHidden();
  await expect(page.getByText("On the map.", { exact: true })).toBeVisible();
  await expect(ideas(page)).toHaveCount(2);
  await expect(markers(page)).toHaveCount(before + 3);
  const { missions, events } = await saved(page);
  expect(missions.at(-1)).toMatchObject({ title, kind: "exploration" });
  expect(events.every(({ event }) => event.source === "suggestion")).toBe(true);

  // Undo makes it an offer again.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone")).toBeVisible();
  await expect(ideas(page)).toHaveCount(3);
  await expect(markers(page)).toHaveCount(before + 3);
  expect(
    (await saved(page)).missions.map((mission) => mission.title),
  ).not.toContain(title);
  expectQuiet();
});

test("a place of the map is saved with its mission, and both go with one Undo", async ({
  page,
}, info) => {
  await start(page, info);
  const count = (await saved(page)).places.length;
  await queue(page, "command", freeTime());
  await ask(page);
  // The first one is mine. The others come from the map.
  await titles(page).nth(1).focus();
  await page.keyboard.press("Enter");
  await expect(card(page).getByRole("heading")).toBeFocused();
  await card(page).getByRole("button", { name: "Add" }).click();
  await expect(page.getByText("On the map.", { exact: true })).toBeVisible();
  const { places, missions } = await saved(page);
  expect(places).toHaveLength(count + 1);
  expect(missions.at(-1)?.place).toBe(places.at(-1)?.id);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Undone")).toBeVisible();
  expect((await saved(page)).places).toHaveLength(count);
});

test("Not now: it is gone, stays gone after a reload, and isn't offered again", async ({
  page,
}, info) => {
  await start(page, info);
  await queue(page, "command", freeTime(), freeTime());
  await ask(page);
  await expect(ideas(page)).toHaveCount(3);
  await titles(page).first().focus();
  await page.keyboard.press("Enter");
  await card(page).getByRole("button", { name: "Not now" }).click();
  await expect(card(page)).toBeHidden();
  await expect(ideas(page)).toHaveCount(2);

  await page.reload();
  await expect(ideas(page)).toHaveCount(2);
  await ask(page);
  await expect(ideas(page)).toHaveCount(3);
  await expect(titles(page).filter({ hasText: "garden" })).toHaveCount(0);
  expect((await saved(page)).events).toEqual([]);
});

test("an AI that lies: a place that nobody found is not on the map", async ({
  page,
}, info) => {
  await start(page, info);
  await queue(page, "command", freeTime());
  await queue(page, "suggest", {
    suggestions: [
      { ref: "c77", title: "See the Moon Palace", reason: "It is free." },
      { ref: "c1", title: "Walk to the Moon Palace", reason: "It is free." },
    ],
  });
  await ask(page);
  // My own places stand in, with a plain reason.
  await expect(titles(page)).toHaveText(["Visit Community garden"]);
  await expect(page.getByText("Moon Palace")).toHaveCount(0);
});

test("spoken: one sentence, and the same marks on the map", async ({
  page,
}, info) => {
  await start(page, info);
  await queue(page, "command", freeTime());
  await page.evaluate(() =>
    sessionStorage.setItem(
      "blip.mock.voice",
      JSON.stringify(["I have an hour free"]),
    ),
  );
  await page.getByRole("button", { name: "Talk to Blip" }).click();
  await expect(
    page.getByRole("region", { name: "Talk to Blip" }),
  ).toContainText("3 side missions nearby.");
  await expect(ideas(page)).toHaveCount(3);
  // It is said once.
  await expect(page.getByText(/^3 side missions nearby/)).toHaveCount(1);
  expect((await saved(page)).events).toEqual([]);
});

test("by itself: a quiet moment later, one line and the marks, and the map stays where it is", async ({
  page,
}, info) => {
  await start(page, info);
  await settledMap(page);
  await page.evaluate(() => {
    const counted = window as unknown as { flights: number };
    counted.flights = 0;
    window.blipMap?.on("movestart", () => counted.flights++);
  });
  await expect(ideas(page)).toHaveCount(3, { timeout: 15_000 });
  await expect(page.getByText(/^3 side missions nearby/)).toBeVisible();
  await settledMap(page);
  const flights = await page.evaluate(
    () => (window as unknown as { flights: number }).flights,
  );
  expect(flights).toBe(0);
  expect((await saved(page)).events).toEqual([]);
});

test("no request says where I am, but the new place that I add", async ({
  page,
}, info) => {
  await start(page, info);
  // The mock server is in the page, so this stands in front of it.
  await page.evaluate(() => {
    const seen: { route: string; text: string }[] = [];
    Object.assign(window, { seen });
    const next = window.fetch;
    window.fetch = async (input, init) => {
      const request = new Request(input, init);
      const { pathname, search } = new URL(request.url);
      const headers = JSON.stringify([...request.headers]);
      const body = await request.clone().text();
      seen.push({
        route: `${request.method} ${pathname}`,
        text: decodeURIComponent(pathname + search) + headers + body,
      });
      return next(input, init);
    };
  });
  // Blip notices them by itself, then I ask, and add one that is not mine yet.
  await expect(ideas(page)).toHaveCount(3, { timeout: 15_000 });
  await queue(page, "command", freeTime());
  await ask(page);
  // The answer is here, and its offers have replaced the first ones.
  await expect(bar(page)).toHaveValue("");
  await expect(ideas(page)).toHaveCount(3);
  await titles(page).nth(1).focus();
  await page.keyboard.press("Enter");
  await card(page).getByRole("button", { name: "Add" }).click();
  await expect(page.getByText("On the map.", { exact: true })).toBeVisible();

  const seen = await page.evaluate(
    () =>
      (window as unknown as { seen: { route: string; text: string }[] }).seen,
  );
  const { latitude, longitude } = sampleWorld.position;
  // Moments have decimals too, and say nothing about a place.
  const moment = /\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)/g;
  const tells = seen.filter(({ text }) =>
    (text.replace(moment, "").match(/-?\d+\.\d+/g) ?? [])
      .map(Number)
      .some(
        (n) => Math.abs(n - latitude) < 0.1 || Math.abs(n - longitude) < 0.1,
      ),
  );
  const asked = seen.filter(({ route }) => route.includes("/ai/suggest/"));
  expect(asked).toHaveLength(2);
  expect(tells.map(({ route }) => route)).toEqual(["POST /api/v1/place/"]);
});

test("the switch for that stays off, and asking still works", async ({
  page,
}, info) => {
  await start(page, info);
  await page.goto("/settings");
  const offer = page.getByRole("switch", { name: "Offer side missions" });
  await expect(offer).toBeChecked();
  await offer.click();
  await expectAccessible(page);
  await page.reload();
  await expect(offer).not.toBeChecked();
  await page.getByRole("button", { name: "Close" }).click();

  await queue(page, "command", freeTime());
  await ask(page);
  await expect(ideas(page)).toHaveCount(3);
});

test("with the AI off, a tap asks for my own places", async ({
  page,
}, info) => {
  await page.addInitScript(() => localStorage.setItem("blip.ai-on", "false"));
  await start(page, info);
  await page.getByRole("button", { name: "Side missions nearby" }).click();
  await expect(
    page.getByText(/^A side mission nearby: Community garden/),
  ).toBeVisible();
  await expect(ideas(page)).toHaveCount(1);
  await ideas(page).click();
  await expect(card(page)).toContainText("It's close, and open now.");
  await expectAccessible(page);
  await card(page).getByRole("button", { name: "Add" }).click();
  await expect(page.getByText("On the map.", { exact: true })).toBeVisible();
  expect((await saved(page)).missions.at(-1)?.place).toBe(GARDEN);
});
