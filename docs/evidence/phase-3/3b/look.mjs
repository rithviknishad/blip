// Measures the glow with 20,000 cells, and takes pictures of it, in the engines of
// Safari and Chrome:
//
//     node docs/evidence/phase-3/3b/look.mjs [folder for pictures]
//
// The map is the small one of the tests. Every trip is invented, between places of the
// sample world. Needs `npm ci` in frontend/. The development server is used, because the
// page can then run the app's own storage file.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const frontend = resolve(import.meta.dirname, "../../../../frontend");
const { chromium, webkit } = createRequire(join(frontend, "package.json"))(
  "@playwright/test",
);
const out = process.argv[2] && resolve(process.argv[2]);
// Other worktrees may be running browser tests, which have time limits.
const { default: oneAtATime } = await import(
  join(frontend, "tests/helpers/oneAtATime.ts")
);
const release = await oneAtATime();
const PORT = 24829;
const base = `http://localhost:${PORT}/`;

const world = JSON.parse(
  readFileSync(join(frontend, "../docs/contracts/sample-world.json"), "utf8"),
);
const place = Object.fromEntries(world.places.map((one) => [one.key, one]));

/** Always the same numbers, evenly between 0 and 1. */
let seed = 7;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

/** Along two streets, around one corner. */
function* trip(from, to) {
  const corner = { latitude: from.latitude, longitude: to.longitude };
  for (const [a, b] of [
    [from, corner],
    [corner, to],
  ])
    for (let i = 0; i <= 200; i++)
      yield [
        a.latitude + ((b.latitude - a.latitude) * i) / 200,
        a.longitude + ((b.longitude - a.longitude) * i) / 200,
      ];
}
/** A few weeks in the sample world. */
const weeks = [
  ["jetty", "promenade"],
  ["promenade", "garden"],
  ["garden", "market"],
  ["market", "post"],
  ["post", "gallery"],
  ["gallery", "nets"],
  ["garden", "jetty"],
].flatMap(([a, b]) => [...trip(place[a], place[b])]);
// And two walks on locked ground, past the edge of the unlocked area.
for (let i = 0; i <= 300; i++)
  weeks.push(
    [9.9771 + i * 0.00003, 76.2818 + i * 0.00006],
    [9.9711 - i * 0.00004, 76.27 + i * 0.0001],
  );

const server = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], {
  cwd: frontend,
  env: { ...process.env, VITE_MOCK: "1", BLIP_FIXTURES: "1" },
  detached: true,
});
for (let tries = 0; ; tries++) {
  const up = await fetch(base).then(
    (r) => r.ok,
    () => false,
  );
  if (up) break;
  if (tries > 60) throw new Error("The app did not start");
  await new Promise((done) => setTimeout(done, 500));
}

const said = [];

/** The app, signed in. Calls `fill` in the page to save cells, and loads it again. */
async function open(browser, { size = "phone", look = "day" }, fill, arg) {
  const context = await browser.newContext(
    size === "desktop"
      ? { viewport: { width: 1440, height: 900 } }
      : {
          viewport: { width: 390, height: 844 },
          deviceScaleFactor: 2,
          hasTouch: true,
        },
  );
  const page = await context.newPage();
  page.on(
    "console",
    (m) => /error|warning/.test(m.type()) && said.push(m.text()),
  );
  page.on("pageerror", (e) => said.push(e.message));
  await page.addInitScript(
    (to) => localStorage.setItem("blip.map-theme", JSON.stringify(to)),
    look,
  );
  await page.goto(base);
  await page.getByLabel("Username").fill("player");
  await page.getByLabel("Password").fill("mock");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Username").waitFor({ state: "hidden" });
  await ready(page);
  const answer = await page.evaluate(fill, arg);
  await page.reload();
  await ready(page);
  // The city file is known only after its header is read, and its ground clears then.
  await page.waitForTimeout(2500);
  return { page, answer };
}
const ready = (page) =>
  page.waitForFunction(
    () =>
      window.blipMap?.loaded() && window.blipMap.getLayer("blip-visited-land"),
  );

const goTo = (page, view) =>
  page.evaluate(
    (to) =>
      new Promise((done) => {
        window.blipMap.once("idle", () => done());
        window.blipMap.jumpTo(to);
        window.blipMap.triggerRepaint();
      }),
    { pitch: 0, bearing: 0, ...view },
  );

/** In the page: saves the ground around positions, as the app does. */
async function rememberTrips(positions) {
  const { createStore } = await import("/src/map/visited/storage.ts");
  const { spotsNear } = await import("/src/map/visited/cells.ts");
  await createStore().add(
    positions.flatMap(([latitude, longitude]) =>
      spotsNear({ latitude, longitude }),
    ),
  );
}

/** In the page: 20,000 cells in and around the city, and how long it takes to read them. */
async function rememberMany(starts) {
  const { createStore } = await import("/src/map/visited/storage.ts");
  const store = createStore();
  const cells = new Map();
  let count = 0;
  // Streets that wander off from the middle of the city, into its neighbour areas.
  for (let i = 0; count < 20_000; i++) {
    let [x, y, turn] = starts[i % starts.length];
    [x, y] = [x + Math.floor(i / starts.length) * 3, y];
    for (let step = 0; step < 500 && count < 20_000; step++) {
      turn += Math.sin(step * 0.3 + i) * 0.4;
      x += Math.cos(turn);
      y += Math.sin(turn);
      const [column, row] = [Math.round(x), Math.round(y)];
      const area = `10/${column >> 7}/${row >> 7}`;
      const list = cells.get(area) ?? new Set();
      cells.set(area, list);
      const cell = (row & 127) * 128 + (column & 127);
      if (!list.has(cell)) count++;
      list.add(cell);
    }
  }
  const spots = [...cells].flatMap(([area, list]) =>
    [...list].map((cell) => [area, cell]),
  );
  await store.add(spots);
  const times = [];
  for (let i = 0; i < 20; i++) {
    const from = performance.now();
    const { visited } = await store.load();
    times.push(performance.now() - from);
    if (visited.size !== cells.size) throw new Error("Not all was read");
  }
  times.sort((a, b) => a - b);
  const { usageDetails } = await navigator.storage.estimate();
  return { count, areas: cells.size, times, bytes: usageDetails?.indexedDB };
}

/** Frame times while the camera flies, with and without the glow. */
const flight = (page, shown) =>
  page.evaluate(async (withGlow) => {
    const map = window.blipMap;
    const ids = ["blip-visited-land", "blip-visited-water"];
    if (!withGlow) ids.forEach((id) => map.removeLayer(id));
    const views = [
      { center: [76.262, 9.966], zoom: 15.5, pitch: 60 },
      { center: [76.27, 9.98], zoom: 13, pitch: 60, bearing: 40 },
      { center: [76.25, 9.97], zoom: 10.6, pitch: 30 },
      { center: [76.3, 10], zoom: 8, pitch: 0 },
      { center: [76.262, 9.966], zoom: 14, pitch: 45, bearing: -30 },
    ];
    // Once without counting, so that every tile of the map is there.
    for (const view of views)
      await new Promise((done) => {
        map.once("idle", done);
        map.jumpTo(view);
        map.triggerRepaint();
      });
    const times = [];
    let last = performance.now();
    let going = true;
    const tick = (at) => {
      times.push(at - last);
      last = at;
      if (going) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    for (const view of views)
      await new Promise((done) => {
        map.once("moveend", done);
        map.easeTo({ ...view, duration: 2000 });
      });
    going = false;
    const sorted = times.slice(2).sort((a, b) => a - b);
    const at = (share) =>
      sorted[Math.floor(share * (sorted.length - 1))].toFixed(1);
    return `median ${at(0.5)} ms, 95% under ${at(0.95)} ms, worst ${at(1)} ms, ${sorted.length} frames`;
  }, shown);

const shot = async (page, name) => {
  await page.waitForTimeout(700); // what moves has come to rest
  await page.screenshot({ path: join(out, `sheet-${name}.png`) });
};

/** Every screen that has something new. */
async function sheets(page) {
  const press = (role, name) =>
    page.getByRole(role, { name, exact: typeof name === "string" }).click();
  await page.evaluate(() => history.pushState(null, "", "/settings"));
  await page.getByText("Where you've been").scrollIntoViewIfNeeded();
  await shot(page, "settings");
  await press("button", /^Sign out/);
  await shot(page, "sign-out");
  await press("button", "Cancel");
  await press("link", /^Where you've been/);
  await shot(page, "page");
  await press("button", "Delete");
  await shot(page, "delete");
  await press("button", "Delete it");
  await shot(page, "nothing");
  await page.evaluate(() => history.pushState(null, "", "/"));
}

/** Two positions at the jetty, a second apart, and then the list of places. */
async function notice(page) {
  const { latitude, longitude } = place.jetty;
  await page.context().grantPermissions(["geolocation"]);
  for (const step of [0, 0.00001, 0.00002, 0.00003]) {
    await page.context().setGeolocation({
      latitude: latitude + step,
      longitude,
      accuracy: 10,
    });
    if (step === 0) {
      await page.getByRole("button", { name: "Go to me" }).click();
      // A notice stays while a mouse is on it, and this one would have to wait.
      await page.mouse.move(195, 300);
    }
    await page.waitForTimeout(1200);
  }
  await page.getByText("Discovered: Harbour ferry jetty").waitFor();
  await shot(page, "notice");
  await page.evaluate(() => history.pushState(null, "", "/places"));
  await shot(page, "places");
}

try {
  const starts = Array.from({ length: 24 }, () => [
    93300 + Math.floor((random() - 0.5) * 60),
    61887 + Math.floor((random() - 0.5) * 60),
    random() * 7,
  ]);
  for (const [name, kind] of Object.entries({ webkit, chromium })) {
    const browser = await kind.launch(
      name === "chromium" ? { channel: "chromium" } : {},
    );
    const { page, answer } = await open(browser, {}, rememberMany, starts);
    const { count, areas, times, bytes } = answer;
    console.log(
      `${name}: ${count} cells in ${areas} areas, read 20 times: median ${times[10].toFixed(1)} ms, worst ${times[19].toFixed(1)} ms` +
        (bytes ? `; on the disk ${Math.round(bytes / 1000)} kB` : ""),
    );
    console.log(`${name}: a flight over them: ${await flight(page, true)}`);
    if (out) {
      mkdirSync(out, { recursive: true });
      await goTo(page, { center: [76.28, 9.98], zoom: 11 });
      await page.screenshot({ path: join(out, `${name}-many.png`) });
    }
    console.log(`${name}: without the glow: ${await flight(page, false)}`);
    await browser.close();
  }

  if (out) {
    const browser = await webkit.launch();
    const views = {
      close: { center: [76.254, 9.963], zoom: 15.4, pitch: 60 },
      flat: { center: [76.263, 9.971], zoom: 13.6 },
      tilted: { center: [76.262, 9.966], zoom: 14, pitch: 60, bearing: 20 },
      edge: { center: [76.287, 9.976], zoom: 14 },
      wide: { center: [76.27, 9.97], zoom: 11.8 },
    };
    for (const size of ["phone", "desktop"])
      for (const look of ["day", "sunset", "night"]) {
        const how = { size, look };
        const { page } = await open(browser, how, rememberTrips, weeks);
        for (const [name, view] of Object.entries(views)) {
          await goTo(page, view);
          await page.screenshot({
            path: join(out, `${size}-${look}-${name}.png`),
          });
        }
        await page.context().close();
      }
    const how = { look: "night" };
    const { page } = await open(browser, how, rememberTrips, weeks);
    await goTo(page, views.flat);
    await sheets(page);
    await notice(page);
    await browser.close();
    console.log(
      `pictures: 2 sizes, 3 looks, ${Object.keys(views).length} views, and 7 of the sheets and the notice`,
    );
  }
  console.log(`console messages: ${[...new Set(said)].join("; ") || "none"}`);
} finally {
  release();
  process.kill(-server.pid);
}
