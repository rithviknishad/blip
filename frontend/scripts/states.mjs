// node scripts/states.mjs : walks every state of the Phase 1 mockups (docs/design/screens)
// and of the app on the mock server, at 390 px, and writes both pictures of each
// state under docs/evidence/phase-1/states/, plus the comparison page index.html.
// With `--measure` it measures the production build on an iPhone and prints JSON.
// Needs the Playwright browser (`npx playwright install chromium`). Each run builds the mock bundle first.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, devices } from "playwright";

const frontend = join(import.meta.dirname, "..");
const repo = join(frontend, "..");
const evidence = join(repo, "docs/evidence/phase-1/states");
const mockups = join(repo, "docs/design/screens");

// The same port as playwright.config.ts and worktree.ts use for the mock build.
const hash = createHash("sha256").update(frontend).digest().readUInt32BE(0);
const port = process.env.BLIP_WEB_PORT
  ? Number(process.env.BLIP_WEB_PORT) + 1
  : 21000 + (hash % 5000) * 4 + 1;
const base = `http://localhost:${port}`;

const SAMPLE_DAY = "2026-12-28"; // a Monday in the sample world
const at = (time) => new Date(`${SAMPLE_DAY}T${time}:00+05:30`);
const ID = {
  ferry: "20000000-0000-4000-8000-000000000001",
  stall: "20000000-0000-4000-8000-000000000002",
  nightRun: "20000000-0000-4000-8000-000000000003",
  parcel: "20000000-0000-4000-8000-000000000004",
  filter: "20000000-0000-4000-8000-000000000005",
  gallery: "20000000-0000-4000-8000-000000000007",
  viewpoint: "20000000-0000-4000-8000-000000000008",
  jetty: "10000000-0000-4000-8000-000000000001",
};
const JETTY = { latitude: 9.98388, longitude: 76.27284 };

/* ---------- page helpers ---------- */

/** Every /api/ request can be answered or held by a rule kept in sessionStorage. */
const RULE_SCRIPT = () => {
  const native = window.fetch.bind(window);
  let mock = null;
  const wrapped = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const rules = JSON.parse(sessionStorage.getItem("states.rules") ?? "[]");
    const rule = rules.find(
      (r) =>
        url.pathname.includes(r.match) &&
        (!r.method || r.method === request.method),
    );
    if (rule && url.pathname.startsWith("/api/")) {
      if (rule.hang) return new Promise(() => {});
      return new Response(JSON.stringify(rule.body ?? {}), {
        status: rule.status ?? 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (mock && url.pathname.startsWith("/api/")) return mock(input, init);
    return native(input, init);
  };
  Object.defineProperty(window, "fetch", {
    configurable: true,
    get: () => wrapped,
    set: (value) => {
      mock = value;
    },
  });
};

/**
 * The mock's own brief names the first mission in its list, which is not always
 * one that can be briefed, so the app shows the plain line. This answer names the
 * ferry, as a real answer would, and is used unless a scenario sets its own rule.
 */
const BRIEF = {
  match: "/api/v1/ai/brief/",
  method: "POST",
  body: {
    headline: "Ferry first, then the stall.",
    next_mission_id: ID.ferry,
    reason: "It comes first.",
    order: [ID.ferry, ID.stall, ID.parcel, ID.viewpoint, ID.gallery],
  },
};

async function rules(page, list) {
  await page.evaluate(
    (value) => sessionStorage.setItem("states.rules", JSON.stringify(value)),
    [...list, BRIEF],
  );
}

/** Forgets the saved query results, and stops the old page from saving them again on the way out. */
async function dropCache(page) {
  await page.evaluate(() => {
    localStorage.removeItem("blip.queries");
    Storage.prototype.setItem = () => {};
  });
}

/** Changes the mock's saved data before the next load. Takes effect on reload. */
async function patchState(page, change) {
  await page.evaluate(
    (source) => {
      const state = JSON.parse(
        sessionStorage.getItem("blip.mock.state") ?? "{}",
      );
      const apply = new Function("s", source);
      apply(state);
      sessionStorage.setItem("blip.mock.state", JSON.stringify(state));
    },
    change.toString().replace(/^[^{]*\{|\}$/g, ""),
  );
}

/** Answers for the next director calls, first one first. */
async function queue(page, key, answers) {
  await page.evaluate(
    ([k, v]) => sessionStorage.setItem(k, v),
    [key, JSON.stringify(answers)],
  );
}

const proposal = (patch) => ({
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

async function signIn(page) {
  await page.goto(`${base}/`);
  await page.getByLabel("Username").fill("player");
  await page.getByLabel("Password").fill("mock");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForFunction(() => !location.pathname.includes("/login"));
  await page
    .getByRole("heading", { name: "Blip" })
    .waitFor({ state: "attached" });
  await page.waitForFunction(
    () => sessionStorage.getItem("blip.mock.state") !== null,
  );
}

/** Signs in, then loads the path with the state the scenario has set up. */
async function go(page, path) {
  await page.goto(`${base}${path}`);
}

/** Waits until the picture stops changing, so a fading or loading part is not caught half way. */
async function settle(page) {
  await sleep(700);
  let previous = await page.screenshot({ type: "png" });
  for (let tries = 0; tries < 12; tries++) {
    await sleep(400);
    const next = await page.screenshot({ type: "png" });
    if (next.equals(previous)) return;
    previous = next;
  }
}

/* ---------- the states ---------- */

const H = (state) => ({ screen: "map-hud", state });
/** Each state: where it is in the app, what the app is set up with, and what to do first. */
const STATES = [
  // map-hud
  {
    ...H("normal"),
    run: async (page) => {
      await go(page, "/");
    },
  },
  {
    ...H("day"),
    time: at("12:00"),
    run: async (page) => {
      await go(page, "/");
    },
  },
  {
    ...H("night"),
    time: at("21:00"),
    run: async (page) => {
      await go(page, "/");
    },
  },
  {
    ...H("empty"),
    setup: (page) =>
      patchState(page, (s) => {
        s.missions = [];
      }),
    run: async (page) => {
      await go(page, "/");
    },
  },
  {
    ...H("loading"),
    setup: (page) => rules(page, [{ match: "/api/v1/mission/", hang: true }]),
    run: async (page) => {
      await dropCache(page);
      await go(page, "/");
    },
  },
  {
    ...H("error"),
    setup: (page) =>
      rules(page, [{ match: "/api/v1/mission/", status: 500, body: {} }]),
    run: async (page) => {
      await dropCache(page);
      await go(page, "/");
    },
  },
  {
    ...H("offline"),
    run: async (page, context) => {
      await page.waitForFunction(
        () => navigator.serviceWorker.controller !== null,
      );
      // One visit with a map on the screen, as a user has had.
      await settle(page);
      await sleep(1500);
      await context.setOffline(true);
      await go(page, "/");
    },
  },
  {
    ...H("unreachable"),
    run: async (page) => {
      await page.evaluate(() => sessionStorage.setItem("blip.mock.down", "1"));
      await go(page, "/");
    },
  },
  {
    ...H("gps-denied"),
    run: async (page) => {
      await go(page, "/");
      await page.getByRole("button", { name: "Go to me" }).click();
    },
  },
  {
    ...H("gps-weak"),
    geo: { ...JETTY, accuracy: 180 },
    run: async (page) => {
      await go(page, "/");
      await page.getByRole("button", { name: "Go to me" }).click();
    },
  },
  {
    ...H("long-title"),
    setup: (page) =>
      patchState(page, (s) => {
        s.missions = s.missions.map((m) =>
          m.id === "20000000-0000-4000-8000-000000000001"
            ? {
                ...m,
                title:
                  "Take the whole family to the new photography exhibition at the harbour gallery",
              }
            : m,
        );
      }),
    run: async (page) => {
      await go(page, "/");
    },
  },
  {
    ...H("waypoint"),
    geo: JETTY,
    run: async (page) => {
      await go(page, "/");
      await page.getByRole("link", { name: /Catch the ferry/ }).click();
      await page.getByRole("button", { name: "Start" }).click();
      await page.getByRole("link", { name: "Close" }).click();
    },
  },
  {
    ...H("edge-arrow"),
    geo: JETTY,
    run: async (page) => {
      await go(page, "/");
      await page.getByRole("link", { name: /Catch the ferry/ }).click();
      await page.getByRole("button", { name: "Start" }).click();
      await page.getByRole("link", { name: "Close" }).click();
      const map = page.getByRole("region", { name: "Map" });
      const box = await map.boundingBox();
      await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.2);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.8, {
        steps: 12,
      });
      await page.mouse.up();
    },
  },
  {
    ...H("complete"),
    fast: true,
    geo: JETTY,
    run: async (page) => {
      await go(page, "/");
      await page.getByRole("link", { name: /Catch the ferry/ }).click();
      await page.getByRole("button", { name: "Start" }).click();
      await page.getByText("On the way").waitFor();
      await page.waitForTimeout(800);
      await page.getByRole("button", { name: "Done" }).click();
      await page.getByRole("link", { name: "Close" }).click();
      await page.getByText("Mission complete").waitFor();
    },
  },
  {
    ...H("unlocked"),
    geo: JETTY,
    run: async (page) => {
      await go(page, "/");
      await page.getByRole("link", { name: /Catch the ferry/ }).click();
      await page.getByRole("button", { name: "Start" }).click();
      await page.getByText("On the way").waitFor();
      await page.waitForTimeout(800);
      await page.getByRole("button", { name: "Done" }).click();
      await page.getByRole("link", { name: "Close" }).click();
      await page.getByText(/^Unlocked:/).waitFor();
    },
  },
  {
    ...H("faded"),
    run: async (page) => {
      await go(page, "/");
      await sleep(7000);
    },
  },

  // brief
  {
    screen: "brief",
    state: "ready",
    run: async (page) => {
      await go(page, "/");
    },
  },
  {
    screen: "brief",
    state: "loading",
    setup: (page) =>
      rules(page, [{ match: "/api/v1/ai/brief/", method: "POST", hang: true }]),
    run: async (page) => {
      await dropCache(page);
      await go(page, "/");
    },
  },
  {
    screen: "brief",
    state: "ai-off",
    setup: (page) =>
      page.evaluate(() => localStorage.setItem("blip.ai-on", "false")),
    run: async (page) => {
      await go(page, "/");
    },
  },
  {
    screen: "brief",
    state: "all-clear",
    gap: "The sample missions moved to 2027 still leave the ferry on the map, so the All clear tag never shows.",
    setup: (page) =>
      patchState(page, (s) => {
        s.missions = s.missions.map((m) => ({ ...m, starts_on: "2027-01-15" }));
      }),
    run: async (page) => {
      await go(page, "/");
    },
  },
  {
    screen: "brief",
    state: "limit",
    setup: (page) =>
      rules(page, [
        {
          match: "/api/v1/ai/status/",
          body: {
            text: "limit_reached",
            stt: "ready",
            tts: "ready",
            spent_this_month: 10,
            monthly_limit: 10,
          },
        },
      ]),
    run: async (page) => {
      await go(page, "/");
    },
  },

  // command-bar
  {
    screen: "command-bar",
    state: "idle",
    run: async (page) => {
      await go(page, "/");
    },
  },
  {
    screen: "command-bar",
    state: "typing",
    run: async (page) => {
      await go(page, "/");
      await page
        .getByRole("textbox", { name: "Tell me what to do" })
        .fill("Post the parcel tomorrow after four");
    },
  },
  {
    screen: "command-bar",
    state: "thinking",
    setup: (page) =>
      rules(page, [
        { match: "/api/v1/ai/command/", method: "POST", hang: true },
      ]),
    run: async (page) => {
      await go(page, "/");
      await say(page, "Post the parcel tomorrow after four");
    },
  },
  {
    screen: "command-bar",
    state: "added",
    run: async (page) => {
      await go(page, "/");
      await say(page, "Post the parcel tomorrow after four");
      await page
        .getByText(/Added|on the map/)
        .first()
        .waitFor();
    },
  },
  {
    screen: "command-bar",
    state: "days-set",
    setup: (page) =>
      queue(page, "blip.mock.ai.command", [
        proposal({
          reply: "Ferry on Tuesday at 7:15.",
          commands: [
            {
              name: "set_days",
              args: {
                mission_id: ID.ferry,
                days: [
                  {
                    date: "2026-12-29",
                    window_start: "07:15",
                    window_end: null,
                  },
                ],
              },
            },
          ],
        }),
      ]),
    run: async (page) => {
      await go(page, "/");
      await say(page, "Ferry this week: Tuesday 7:15");
    },
  },
  {
    screen: "command-bar",
    state: "question",
    setup: (page) =>
      queue(page, "blip.mock.ai.command", [
        proposal({
          reply: "",
          question: "Where does the ladder go back?",
          options: ["Community garden", "Harbour gallery"],
        }),
      ]),
    run: async (page) => {
      await go(page, "/");
      await say(page, "Put the ladder back");
    },
  },
  {
    screen: "command-bar",
    state: "confirm",
    setup: (page) =>
      queue(page, "blip.mock.ai.command", [
        proposal({
          commands: [
            { name: "delete_mission", args: { mission_id: ID.parcel } },
          ],
        }),
      ]),
    run: async (page) => {
      await go(page, "/");
      await say(page, "Delete the parcel");
    },
  },
  {
    screen: "command-bar",
    state: "confirm-many",
    setup: (page) =>
      queue(page, "blip.mock.ai.command", [
        proposal({
          commands: [
            {
              name: "update_mission",
              args: { mission_id: ID.parcel, title: "Post the parcel today" },
            },
            {
              name: "update_mission",
              args: { mission_id: ID.viewpoint, title: "See the viewpoint" },
            },
          ],
        }),
      ]),
    run: async (page) => {
      await go(page, "/");
      await say(page, "Rename both");
    },
  },
  {
    screen: "command-bar",
    state: "not-understood",
    setup: (page) =>
      queue(page, "blip.mock.ai.command", [proposal({ reply: "" })]),
    run: async (page) => {
      await go(page, "/");
      await say(page, "asdf");
    },
  },
  {
    screen: "command-bar",
    state: "error",
    setup: (page) =>
      queue(page, "blip.mock.ai.command", [{ status: 500, body: {} }]),
    run: async (page) => {
      await go(page, "/");
      await say(page, "Post the parcel");
    },
  },
  {
    screen: "command-bar",
    state: "ai-off",
    setup: (page) =>
      page.evaluate(() => localStorage.setItem("blip.ai-on", "false")),
    run: async (page) => {
      await go(page, "/");
    },
  },

  // mission-card
  {
    screen: "mission-card",
    state: "available",
    run: async (page) => {
      await go(page, `/missions/${ID.viewpoint}`);
    },
  },
  {
    screen: "mission-card",
    state: "upcoming",
    run: async (page) => {
      await go(page, `/missions/${ID.ferry}`);
    },
  },
  {
    screen: "mission-card",
    state: "active",
    run: async (page) => {
      await go(page, `/missions/${ID.ferry}`);
      await page.getByRole("button", { name: "Start" }).click();
    },
  },
  {
    screen: "mission-card",
    state: "arrived",
    geo: JETTY,
    run: async (page) => {
      await go(page, `/missions/${ID.ferry}`);
      await page.getByRole("button", { name: "Start" }).click();
    },
  },
  {
    screen: "mission-card",
    state: "locked-waiting",
    run: async (page) => {
      await go(page, `/missions/${ID.stall}`);
    },
  },
  {
    screen: "mission-card",
    state: "locked-closed",
    run: async (page) => {
      await go(page, `/missions/${ID.gallery}`);
    },
  },
  {
    screen: "mission-card",
    state: "overdue",
    time: at("09:00"),
    run: async (page) => {
      await go(page, `/missions/${ID.ferry}`);
    },
  },
  {
    screen: "mission-card",
    state: "missed",
    time: new Date("2026-12-29T09:00:00+05:30"),
    run: async (page) => {
      await go(page, `/missions/${ID.parcel}`);
    },
  },
  {
    screen: "mission-card",
    state: "done",
    geo: JETTY,
    run: async (page) => {
      await go(page, `/missions/${ID.ferry}`);
      await page.getByRole("button", { name: "Start" }).click();
      await page.getByText("On the way").waitFor();
      await page.waitForTimeout(800);
      await page.getByRole("button", { name: "Done" }).click();
      await page.getByText("Mission complete").waitFor();
      await go(page, `/missions/${ID.ferry}`);
    },
  },
  {
    screen: "mission-card",
    state: "no-place",
    run: async (page) => {
      await go(page, `/missions/${ID.filter}`);
    },
  },
  {
    screen: "mission-card",
    state: "long-title",
    setup: (page) =>
      patchState(page, (s) => {
        s.missions = s.missions.map((m) =>
          m.id === "20000000-0000-4000-8000-000000000008"
            ? {
                ...m,
                title:
                  "Take the whole family to the new photography exhibition at the harbour gallery",
              }
            : m,
        );
      }),
    run: async (page) => {
      await go(page, `/missions/${ID.viewpoint}`);
    },
  },

  // mission-list
  {
    screen: "mission-list",
    state: "normal",
    run: async (page) => {
      await go(page, "/missions");
    },
  },
  {
    screen: "mission-list",
    state: "loading",
    setup: (page) => rules(page, [{ match: "/api/v1/mission/", hang: true }]),
    run: async (page) => {
      await dropCache(page);
      await go(page, "/missions");
    },
  },
  {
    screen: "mission-list",
    state: "empty",
    setup: (page) =>
      patchState(page, (s) => {
        s.missions = [];
      }),
    run: async (page) => {
      await go(page, "/missions");
    },
  },
  {
    screen: "mission-list",
    state: "filtered",
    run: async (page) => {
      await go(page, "/");
      for (const name of [/Main, /, /Chores, /, /Explore, /])
        await page.getByRole("button", { name }).click();
      await page.getByRole("link", { name: "All missions" }).click();
    },
  },

  // mission-form
  {
    screen: "mission-form",
    state: "create",
    run: async (page) => {
      await go(page, "/missions/new");
      await page.getByLabel("What", { exact: true }).fill("Night market run");
    },
  },
  {
    screen: "mission-form",
    state: "roster",
    run: async (page) => {
      await go(page, `/missions/${ID.ferry}/edit`);
    },
  },
  {
    screen: "mission-form",
    state: "errors",
    run: async (page) => {
      await go(page, "/missions/new");
      await page.getByRole("button", { name: "Save mission" }).click();
    },
  },
  {
    screen: "mission-form",
    state: "saving",
    setup: (page) =>
      rules(page, [{ match: "/api/v1/mission/", method: "POST", hang: true }]),
    run: async (page) => {
      await go(page, "/missions/new");
      await page.getByLabel("What", { exact: true }).fill("Night market run");
      await page.getByRole("button", { name: "Save mission" }).click();
    },
  },
  {
    screen: "mission-form",
    state: "save-failed",
    setup: (page) =>
      rules(page, [
        { match: "/api/v1/mission/", method: "POST", status: 500, body: {} },
      ]),
    run: async (page) => {
      await go(page, "/missions/new");
      await page.getByLabel("What", { exact: true }).fill("Night market run");
      await page.getByRole("button", { name: "Save mission" }).click();
    },
  },
  {
    screen: "mission-form",
    state: "delete",
    run: async (page) => {
      await go(page, `/missions/${ID.ferry}`);
      await page.getByRole("button", { name: "Delete" }).click();
    },
  },

  // place-book
  {
    screen: "place-book",
    state: "list",
    run: async (page) => {
      await go(page, "/places");
    },
  },
  {
    screen: "place-book",
    state: "loading",
    setup: (page) => rules(page, [{ match: "/api/v1/place/", hang: true }]),
    run: async (page) => {
      await dropCache(page);
      await go(page, "/places");
    },
  },
  {
    screen: "place-book",
    state: "empty",
    setup: (page) =>
      patchState(page, (s) => {
        s.places = [];
      }),
    run: async (page) => {
      await go(page, "/places");
    },
  },
  {
    screen: "place-book",
    state: "error",
    setup: (page) =>
      rules(page, [{ match: "/api/v1/place/", status: 500, body: {} }]),
    run: async (page) => {
      await dropCache(page);
      await go(page, "/places");
    },
  },
  {
    screen: "place-book",
    state: "search",
    run: async (page) => {
      await go(page, "/places/search");
      await page.getByLabel("Name of a place").fill("museum");
      await page.getByRole("button", { name: "Search the map" }).click();
    },
  },
  {
    screen: "place-book",
    state: "search-none",
    run: async (page) => {
      await go(page, "/places/search");
      await page.getByLabel("Name of a place").fill("blue door shop");
      await page.getByRole("button", { name: "Search the map" }).click();
    },
  },
  {
    screen: "place-book",
    state: "edit",
    run: async (page) => {
      await go(page, `/places/${ID.jetty}/edit`);
    },
  },
  {
    screen: "place-book",
    state: "delete",
    run: async (page) => {
      await go(page, `/places/${ID.jetty}`);
      await page.getByRole("button", { name: "Delete" }).click();
    },
  },

  // pin-drop
  {
    screen: "pin-drop",
    state: "moving",
    run: async (page) => {
      await go(page, "/places/new");
      await page.getByRole("button", { name: "Drop a pin" }).click();
    },
  },
  {
    screen: "pin-drop",
    state: "gps-denied",
    run: async (page) => {
      await go(page, "/places/new");
      await page.getByRole("button", { name: "I'm here" }).click();
    },
  },
  {
    screen: "pin-drop",
    state: "gps-weak",
    geo: { ...JETTY, accuracy: 180 },
    run: async (page) => {
      await go(page, "/places/new");
      await page.getByRole("button", { name: "I'm here" }).click();
    },
  },

  // login
  {
    screen: "login",
    state: "idle",
    signedOut: true,
    run: async (page) => {
      await go(page, "/");
    },
  },
  {
    screen: "login",
    state: "submitting",
    signedOut: true,
    setup: (page) =>
      rules(page, [
        { match: "/api/v1/auth/login/", method: "POST", hang: true },
      ]),
    run: async (page) => {
      await go(page, "/");
      await page.getByLabel("Username").fill("player");
      await page.getByLabel("Password").fill("mock");
      await page.getByRole("button", { name: "Sign in" }).click();
    },
  },
  {
    screen: "login",
    state: "wrong",
    signedOut: true,
    run: async (page) => {
      await go(page, "/");
      await page.getByLabel("Username").fill("player");
      await page.getByLabel("Password").fill("wrong-password");
      await page.getByRole("button", { name: "Sign in" }).click();
    },
  },
  {
    screen: "login",
    state: "too-many",
    signedOut: true,
    setup: (page) =>
      rules(page, [
        { match: "/api/v1/auth/login/", method: "POST", status: 429, body: {} },
      ]),
    run: async (page) => {
      await go(page, "/");
      await page.getByLabel("Username").fill("player");
      await page.getByLabel("Password").fill("mock");
      await page.getByRole("button", { name: "Sign in" }).click();
    },
  },
  {
    screen: "login",
    state: "unreachable",
    signedOut: true,
    run: async (page) => {
      await go(page, "/");
      await page.evaluate(() => sessionStorage.setItem("blip.mock.down", "1"));
      await page.getByLabel("Username").fill("player");
      await page.getByLabel("Password").fill("mock");
      await page.getByRole("button", { name: "Sign in" }).click();
    },
  },

  // settings
  {
    screen: "settings",
    state: "normal",
    run: async (page) => {
      await go(page, "/settings");
    },
  },
  {
    screen: "settings",
    state: "ai-off",
    setup: (page) =>
      page.evaluate(() => localStorage.setItem("blip.ai-on", "false")),
    run: async (page) => {
      await go(page, "/settings");
    },
  },
  {
    screen: "settings",
    state: "limit",
    setup: (page) =>
      rules(page, [
        {
          match: "/api/v1/ai/status/",
          body: {
            text: "limit_reached",
            stt: "ready",
            tts: "ready",
            spent_this_month: 10,
            monthly_limit: 10,
          },
        },
      ]),
    run: async (page) => {
      await go(page, "/settings");
    },
  },
];

async function say(page, text) {
  await page.getByRole("textbox", { name: "Tell me what to do" }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

/* ---------- running ---------- */

const SCREEN = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };
const phone = { ...devices["iPhone 14"], ...SCREEN, locale: "en-US" };

async function newPage(browser, { time, geo, signedOut }) {
  const context = await browser.newContext({
    ...phone,
    permissions: geo ? ["geolocation"] : [],
  });
  if (geo)
    await context.setGeolocation({
      latitude: geo.latitude,
      longitude: geo.longitude,
      accuracy: geo.accuracy ?? 12,
    });
  await context.addInitScript(RULE_SCRIPT);
  const page = await context.newPage();
  await page.clock.install({ time: time ?? at("06:20") });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // Rules and flags live in sessionStorage, which needs the app's own page.
  if (signedOut) await page.goto(`${base}/`);
  else {
    await signIn(page);
    await rules(page, []);
  }
  return { context, page, errors };
}

/** The app, for one state, as a JPEG no larger than 60 KB. */
async function jpeg(page, file) {
  let quality = 80;
  let bytes = await page.screenshot({ type: "jpeg", quality });
  while (bytes.length > 60_000 && quality > 30) {
    quality -= 10;
    bytes = await page.screenshot({ type: "jpeg", quality });
  }
  writeFileSync(file, bytes);
  return { bytes: bytes.length, quality };
}

async function mockupShot(browser, screen, state, file) {
  const context = await browser.newContext(phone);
  const page = await context.newPage();
  await page.goto(`file://${join(mockups, `${screen}.html`)}#${state}`);
  await page.waitForTimeout(400);
  await settle(page);
  await jpeg(page, file);
  await context.close();
}

async function runState(browser, entry) {
  const name = `${entry.screen}-${entry.state}`;
  if (entry.gap) return { name, ok: false, reason: entry.gap, errors: [] };
  const { context, page, errors } = await newPage(browser, entry);
  try {
    if (entry.setup) await entry.setup(page);
    await entry.run(page, context);
    // The banner of a finished mission goes after 1.8 s, so it is caught at once.
    if (!entry.fast) await settle(page);
    const app = await jpeg(page, join(evidence, `${name}-app.jpg`));
    await context.close();
    return { name, ok: true, app, errors };
  } catch (error) {
    await page
      .screenshot({
        path: join(evidence, `${name}-app.jpg`),
        type: "jpeg",
        quality: 60,
      })
      .catch(() => {});
    await context.close();
    return {
      name,
      ok: false,
      reason: String(error.message).split("\n")[0],
      errors,
    };
  }
}

export const NOTES = {
  "map-hud-normal":
    "No distance on the objective tag, because this run gives no location. The brief words are a test answer, not the mockup copy.",
  "map-hud-day":
    "At 12:00 the ferry has passed, so the objective is the market stall (Until 1:00 PM) and Main shows 1. The mockup still shows the ferry. The day look is a light map, as in the mockup.",
  "map-hud-night":
    "At 21:00 the objective is the harbour viewpoint and Main shows 0. The night look is a bit brighter and more purple than the mockup.",
  "map-hud-empty":
    "Same words and example chip as the mockup. The app shows a plain line over the bar and no objective tag.",
  "map-hud-loading":
    "The app shows a full-screen 'Opening the map' message with a blank bar, not the tag with dots that the mockup shows.",
  "map-hud-error":
    "The app shows the title 'Your missions didn't load.' A tap on it opens the list, which has 'Try again'. The mockup has the button in a banner.",
  "map-hud-offline":
    "Same notice, under the legend. The buttons that write are dimmed. The map is drawn from what was kept (`offline.spec.ts` compares it).",
  "map-hud-unreachable":
    "The notice matches, but the app has no 'Try again' button next to it. The mockup has one.",
  "map-hud-gps-denied":
    "Same words. The app shows them in yellow over the bar area, and the map is not moved.",
  "map-hud-gps-weak":
    "Same words. The app centres the map on the device at the jetty, so the objective reads 0 m.",
  "map-hud-long-title":
    "The title is cut to 'TAKE THE WHOLE FAMILY TO TH...' as the mockup does. The tag shows the time 6:40 AM, not 'Open 4.4 km', and the plain line is still there.",
  "map-hud-waypoint":
    "No waypoint line is drawn, because the device is at the jetty (0 m). The app shows the notice 'Catch the ferry started' with Undo.",
  "map-hud-edge-arrow":
    "After the drag the map is still loading, so most of it is blank purple. No edge arrow with a distance is drawn. The tag reads 'Now 0 m'.",
  "map-hud-complete":
    "The banner has the same place, colour and words. The app's map is centred on the jetty.",
  "map-hud-unlocked":
    "The notice 'Unlocked: Open the market stall' with Undo matches. The app's objective is the viewpoint, as the mockup's is.",
  "map-hud-faded":
    "The legend chips and the 2D and locate buttons fade after 7 s. The objective tag and the bar stay, as in the mockup.",
  "brief-ready":
    "The app takes the brief once it arrives. Its words are a test answer ('Ferry first, then the stall'), not the mockup copy.",
  "brief-loading":
    "While the brief loads, the app shows the plain line, not 'Reading your day...'.",
  "brief-ai-off":
    "The app shows the plain line, as the mockup does. The notice 'Blip's AI is off' with 'Add by form' stands under the legend.",
  "brief-all-clear":
    "NOT REACHED: the sample missions moved to 2027 still leave the ferry on the map, so the 'All clear' tag never shows.",
  "brief-limit":
    "The budget message is in a bubble over the bar, as in the mockup, with 'Add by form'. The app still shows the plain line 'Next: Catch the ferry' above it.",
  "command-bar-idle":
    "Same as the map state. The brief words are a test answer.",
  "command-bar-typing":
    "The typed words stay in the bar with the send arrow. The mockup's two example chips above the bar are not shown.",
  "command-bar-thinking":
    "The app shows 'Thinking...' in the brief line and keeps the sent words in the bar, dimmed. The mockup's bar is empty.",
  "command-bar-added":
    "The mockup shows '2 missions on the map.' The app shows 'It's on the map.' and the notice 'On the map.' with Undo, and one mission is added (Chores 2).",
  "command-bar-days-set":
    "The test answer sets one day, so the app says '1 day set.' and the mockup '4 days set.'",
  "command-bar-question":
    "Same question layout, with answers as chips and a close X. The app's second chip is cut at the right edge, as the mockup's is not.",
  "command-bar-confirm":
    "Same card. The app's buttons say 'Delete mission' and 'Keep it'. The mockup says 'Yes, delete' and 'No'.",
  "command-bar-confirm-many":
    "The app says for each mission what changes, field by field. The mockup shows its new time only.",
  "command-bar-not-understood":
    "The app does not show 'I didn't get that. Try a task and a place.' It shows 'That didn't go through. Your words are still here.' and keeps 'asdf' in the bar.",
  "command-bar-error":
    "The notice matches the mockup's words, but the app has no 'Try again' action. The words stay in the bar.",
  "command-bar-ai-off":
    "The notice 'Blip's AI is off' with 'Add by form' stands under the legend. The mockup has it over the legend.",
  "mission-card-available":
    "The app adds 'Edit' and 'Delete' links that the mockup does not show, and it shows no distance because there is no location.",
  "mission-card-upcoming":
    "The app adds 'Edit' and 'Delete' links. The mockup shows the distance (1.2 km) and the app does not.",
  "mission-card-active":
    "The app adds 'Edit' and 'Delete' and a notice 'Catch the ferry started' with Undo over the card. The mockup has no notice.",
  "mission-card-arrived":
    "At the jetty the app keeps 'On the way, until 7:10 AM' with Directions. It does not switch to 'You're at Harbour ferry jetty. Done with it?' as the mockup shows.",
  "mission-card-locked-waiting":
    "The app's button says 'Go to Catch the ferry', the mockup's 'Go to catch the ferry'. The app shows no distance.",
  "mission-card-locked-closed":
    "The app shows Skip, Edit and Delete under 'Harbour gallery opens tomorrow, 10:00 AM'. The mockup's mission and time differ because the sample state differs.",
  "mission-card-overdue":
    "The app's card for this state is the one for the parcel (overdue at 09:00 shows the stall as the objective). The mockup's overdue card is 'Post the parcel'.",
  "mission-card-done":
    "The app's card reads 'Done' with Edit and Delete and no Undo button on the card. The mockup has an Undo button there.",
  "mission-card-no-place":
    "The app shows 'Next: Thursday' for this monthly mission and no DONE button. The mockup shows 'Any time today' and DONE.",
  "mission-card-long-title":
    "The app shows the long title in full with 'Fishing nets viewpoint, about 30 min' and 'Any time'. The mockup shows another mission's copy.",
  "mission-card-missed":
    "The app shows the parcel as missed-after-its-window ('Old town post office opens 10:00 AM'). The mockup shows the ferry 'Missed, ended 7:10 AM'. The sample state differs.",
  "mission-list-normal":
    "The app's groups are Now, Later today, Locked and Another day. The mockup has a Done group. The app shows no distances on the rows of the sheet's first group.",
  "mission-list-loading":
    "Same skeleton rows. The app's are purple with a fade. The mockup's are flat.",
  "mission-list-empty": "Same words. The app has no icon above 'A fresh map'.",
  "mission-list-filtered": "Same words. The app has no icon above the text.",
  "mission-form-create":
    "The app's Kind is Chores and Where is Anywhere, because the scenario only typed a title. The mockup shows Main and Promenade night market.",
  "mission-form-roster":
    "The app shows 'Different every day' selected and the Time row below the fold. The mockup shows Mon 6:40 AM to 7:10 AM.",
  "mission-form-errors":
    "The message 'Give it a name.' matches. The app's Where stays at Anywhere, and the mockup's is set.",
  "mission-form-saving":
    "The app shows 'SAVING' dimmed on the same sheet. The mockup's title is Edit mission and its button says 'SAVING...'. The app's sheet is New mission.",
  "mission-form-save-failed":
    "The app shows 'That didn't save. Your changes are still here.' over the Save button, and the button still says 'SAVE MISSION'. The mockup says 'TRY AGAIN'.",
  "mission-form-delete":
    "The dialog is on the mission card, not on the form, because the form has no Delete button. The app's buttons say 'Delete' and 'Keep it'. The mockup says 'Delete mission'.",
  "place-book-list":
    "Nearest first, with distances, when the phone knows where it is. This run gives no location, so the places are in the order of their names.",
  "place-book-loading":
    "Same five skeleton rows. The app's bottom bar has 'Search the map' next to 'ADD PLACE', which the mockup does not.",
  "place-book-empty":
    "The app has 'Search the map' next to 'ADD PLACE'. The mockup has only 'ADD PLACE'.",
  "place-book-error":
    "The message and 'Try again' match. The app has the two bottom buttons, which the mockup does not.",
  "place-book-search":
    "The mockup shows 'museum' with two results. The app shows 'Harbour' in the field and no results, because the search runs only on the button.",
  "place-book-search-none":
    "The mockup shows 'Nothing found for blue door shop' and 'Drop a pin'. The app shows the typed text and the button, with no message.",
  "place-book-edit":
    "The mockup edits Harbour gallery and the app edits Harbour ferry jetty (sample state). The app's type grid is cut off below the fold.",
  "place-book-delete":
    "The app dialog reads 'Delete Harbour ferry jetty?' with '1 mission uses it. It stays, without a place.' The mockup's is for Harbour gallery with 2 missions.",
  "pin-drop-moving":
    "The pin and the 'USE THIS SPOT' and 'I'm here' buttons match. The app also shows the plain line 'Ferry first, then the stall' under the pin hint, so there are two bubbles.",
  "pin-drop-gps-denied":
    "The app opens the NEW PLACE form with the message under 'Where', not the pin screen the mockup shows.",
  "pin-drop-gps-weak":
    "The app opens the NEW PLACE form with 'Where you are, within about 180 m' and 'Move the pin', not the pin screen the mockup shows.",
  "login-idle":
    "Same layout and words. The map behind is the live map, not the still picture.",
  "login-submitting":
    "The app's button says 'SIGNING IN' dimmed, without dots. The mockup says 'SIGNING IN...'.",
  "login-wrong":
    "The message matches. The app has a focus ring on the password field.",
  "login-too-many":
    "The message 'Too many tries. Wait a minute.' matches. The app's password has 4 dots (the test password) against the mockup's 8.",
  "login-unreachable":
    "The message matches. The app keeps the typed username, which the mockup's empty fields do not.",
  "settings-normal":
    "The budget line says '$1.25 of $10.00' (sample data) against the mockup's $1.84. The timezone is a dropdown in the app, a plain box in the mockup.",
  "settings-ai-off":
    "The app shows 'Off' with no budget figure. The mockup shows '$0.00 of $10.00 this month'.",
  "settings-limit":
    "Same budget line and toggle. The timezone is a dropdown in the app.",
};

/** The comparison page: one row per state, mockup beside app, with the difference named. */
function comparison(results) {
  const rows = [];
  for (const { entry, result } of results) {
    const name = `${entry.screen}-${entry.state}`;
    const app = result.ok
      ? `<img src="${name}-app.jpg" width="390" height="844" alt="App: ${name}">`
      : `<p class="gap">Not reached: ${result.reason}</p>`;
    rows.push(
      `<tr><th>${entry.screen}<br>${entry.state}</th><td><img src="${name}-mockup.jpg" width="390" height="844" alt="Mockup: ${name}"></td><td>${app}</td><td>${NOTES[name] ?? (result.ok ? "" : "Not reached.")}</td></tr>`,
    );
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Phase 1 states: mockup and app</title><style>body{font:16px/1.4 system-ui;margin:24px;color:#222}table{border-collapse:collapse}td,th{vertical-align:top;padding:8px;border-bottom:1px solid #ddd;text-align:left}img{display:block;width:390px;height:auto}.gap{color:#8a1c1c;width:390px}td:last-child{max-width:360px}</style></head><body><h1>Phase 1 states, mockup and app</h1><p>Both at 390 px wide. The map behind each picture is the same sample area in both; the notes name what differs in the app.</p><table><thead><tr><th>State</th><th>Mockup</th><th>App</th><th>Difference</th></tr></thead><tbody>${rows.join("")}</tbody></table></body></html>\n`;
}

async function measure(browser) {
  // Phone, production build, the mock server. Times run from the start of the navigation
  // to the moment the objective tag is on screen, on this Mac's clock.
  const setup = await newPage(browser, {});
  const storage = await setup.context.storageState();
  await setup.context.close();
  const runs = { firstVisit: [], withServiceWorker: [] };
  // Every script that has finished loading on the page, with the time it finished.
  const watch = (page) => {
    const scripts = [];
    page.on("requestfinished", async (request) => {
      if (request.resourceType() !== "script") return;
      const sizes = await request.sizes();
      scripts.push({ at: Date.now(), transfer: sizes.responseBodySize });
    });
    return scripts;
  };
  const visit = async (page, scripts, start) => {
    await page.waitForSelector(".obj-tag", { timeout: 20000 });
    const at = Date.now();
    const before = scripts.filter((s) => s.at <= at);
    return {
      ms: at - start,
      files: before.length,
      transferBytes: before.reduce((n, s) => n + s.transfer, 0),
    };
  };
  // First visit: a new browser profile, no service worker, no cache.
  for (let i = 0; i < 5; i++) {
    const context = await browser.newContext({
      ...phone,
      storageState: storage,
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(at("06:20"));
    const scripts = watch(page);
    const start = Date.now();
    await page.goto(`${base}/`);
    runs.firstVisit.push(await visit(page, scripts, start));
    await context.close();
  }
  // With the service worker: the same profile after the app is installed and reloaded.
  for (let i = 0; i < 5; i++) {
    const context = await browser.newContext({
      ...phone,
      storageState: storage,
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(at("06:20"));
    await page.goto(`${base}/`);
    await page.waitForFunction(
      () => navigator.serviceWorker.controller !== null,
      null,
      {
        timeout: 20000,
      },
    );
    const scripts = watch(page);
    const start = Date.now();
    await page.reload();
    runs.withServiceWorker.push(await visit(page, scripts, start));
    await context.close();
  }
  const median = (list) => {
    const sorted = list.map((x) => x.ms).sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };
  const first = runs.firstVisit[0];
  return {
    device: "iPhone 14 emulation, 390 x 844",
    build: "npm run build:mock (production bundle, mock server in the page)",
    note: "Mock server answers in the page, so no network time is included. Measured on a Mac, not on a phone. Each number is from one profile load; the runs are listed.",
    firstVisit: {
      runsMs: runs.firstVisit.map((x) => x.ms),
      medianMs: median(runs.firstVisit),
    },
    withServiceWorker: {
      runsMs: runs.withServiceWorker.map((x) => x.ms),
      medianMs: median(runs.withServiceWorker),
    },
    jsBeforeObjective: {
      basis: "first visit, first run",
      files: first.files,
      transferBytes: first.transferBytes,
    },
  };
}

async function startPreview() {
  const child = spawn(
    "npx",
    [
      "vite",
      "preview",
      "--mode",
      "mock",
      "--outDir",
      "dist-mock",
      "--port",
      String(port),
      "--strictPort",
    ],
    {
      cwd: frontend,
      env: { ...process.env, BLIP_FIXTURES: "1" },
      stdio: "ignore",
    },
  );
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(base);
      if (response.ok) return child;
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  child.kill();
  throw new Error(`The preview server did not start on ${base}.`);
}

async function main() {
  const measureOnly = process.argv.includes("--measure");
  execFileSync("npm", ["run", "--silent", "build:mock"], {
    cwd: frontend,
    stdio: "inherit",
  });
  const preview = await startPreview();
  const browser = await chromium.launch();
  try {
    if (measureOnly) {
      console.log(JSON.stringify(await measure(browser), null, 2));
      return;
    }
    if (!process.env.BLIP_STATES_ONLY)
      rmSync(evidence, { recursive: true, force: true });
    mkdirSync(evidence, { recursive: true });
    const results = [];
    const only = process.env.BLIP_STATES_ONLY?.split(",");
    for (const entry of STATES.filter(
      (e) => !only || only.includes(`${e.screen}-${e.state}`),
    )) {
      const result = await runState(browser, entry);
      results.push({ entry, result });
      console.log(
        `${result.ok ? "ok  " : "GAP "} ${result.name}${result.ok ? ` ${result.app.bytes} bytes q${result.app.quality}` : ` : ${result.reason}`}`,
      );
    }
    // The mockups, one per state, from the same design files.
    for (const { entry } of results) {
      await mockupShot(
        browser,
        entry.screen,
        entry.state,
        join(evidence, `${entry.screen}-${entry.state}-mockup.jpg`),
      );
    }
    // BLIP_STATES_ONLY=name,name takes a few pictures again and leaves the page.
    if (!only) writeFileSync(join(evidence, "index.html"), comparison(results));
    const reached = results.filter(({ result }) => result.ok).length;
    console.log(`${reached} of ${results.length} states reached`);
    const oversize = readdirSync(evidence).filter(
      (f) => f.endsWith(".jpg") && statSync(join(evidence, f)).size > 60_000,
    );
    console.log(`pictures over 60 KB: ${oversize.length}`);
  } finally {
    await browser.close();
    preview.kill();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
