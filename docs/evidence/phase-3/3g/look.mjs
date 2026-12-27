// Looks for ways through a real city in the built app, in the engines of Safari and
// Chrome, and measures how long the map stands still meanwhile:
//
//     npm --prefix frontend run build:mock
//     node docs/evidence/phase-3/3g/look.mjs <folder with map files> [folder for pictures]
//
// The folder holds world.pmtiles and paris.pmtiles of the experiment
// (spikes/s6-world-map/run.sh cuts them). They are linked into frontend/public/tiles/,
// which git ignores.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const frontend = resolve(import.meta.dirname, "../../../../frontend");
const { chromium, webkit } = createRequire(join(frontend, "package.json"))(
  "@playwright/test",
);
const [data, out] = process.argv.slice(2).map((path) => resolve(path));
// Other worktrees may be running browser tests, which have time limits.
const { default: oneAtATime } = await import(
  join(frontend, "tests/helpers/oneAtATime.ts")
);
const release = await oneAtATime();
const PORT = 24819;
const base = `http://localhost:${PORT}/`;

const FILES = {
  "world.pmtiles": "world",
  "areas/10-518-352-20261224.pmtiles": "paris",
};
const tiles = join(frontend, "public/tiles");
mkdirSync(join(tiles, "areas"), { recursive: true });
for (const [name, file] of Object.entries(FILES)) {
  const from = join(data, `${file}.pmtiles`);
  if (!existsSync(from)) throw new Error(`No file ${from}`);
  rmSync(join(tiles, name), { force: true });
  symlinkSync(from, join(tiles, name));
}
const server = spawn(
  "npx",
  `vite preview --mode mock --outDir dist-mock --port ${PORT} --strictPort`.split(
    " ",
  ),
  { cwd: frontend, detached: true },
);

/** From, to, and what the full engine of the experiment said (s7-road-route.md). */
const PAIRS = [
  ["Notre-Dame", [48.853, 2.3499], "Sacré-Cœur", [48.8867, 2.3431], 5505],
  ["Louvre", [48.8606, 2.3376], "Gare de Lyon", [48.8443, 2.3744], 4222],
  ["Arc de Triomphe", [48.8738, 2.295], "Bastille", [48.8532, 2.3692], 7647],
  ["Panthéon", [48.8462, 2.3464], "La Villette", [48.8938, 2.3903], 9006],
  ["Place d'Italie", [48.8316, 2.3556], "Orsay", [48.86, 2.3266], 4525],
  ["Louvre", [48.8606, 2.3376], "Notre-Dame", [48.853, 2.3499]],
  ["Panthéon", [48.8462, 2.3464], "Bastille", [48.8532, 2.3692]],
  // The longest one, three times.
  ["Versailles", [48.8048, 2.1203], "Vincennes", [48.8427, 2.435]],
  ["Versailles", [48.8048, 2.1203], "Vincennes", [48.8427, 2.435]],
  ["Versailles", [48.8048, 2.1203], "Vincennes", [48.8427, 2.435]],
];
const FERRY = "20000000-0000-4000-8000-000000000001";
const JETTY = "10000000-0000-4000-8000-000000000001";
const said = [];

/** The app, signed in, on the way to `goal`. There is no position yet. */
async function open(
  browser,
  goal,
  { size = "phone", look = "day", path } = {},
) {
  const context = await browser.newContext({
    ...(size === "desktop"
      ? { viewport: { width: 1440, height: 900 } }
      : {
          viewport: { width: 390, height: 844 },
          deviceScaleFactor: 2,
          hasTouch: true,
        }),
    permissions: ["geolocation"],
  });
  const page = await context.newPage();
  page.on(
    "console",
    (m) => /error|warning/.test(m.type()) && said.push(m.text()),
  );
  page.on("pageerror", (e) => said.push(e.message));
  await page.route("**/config.json", (route) =>
    route.fulfill({
      json: {
        api_url: "",
        map_center: { latitude: 48.857, longitude: 2.35 },
        map_zoom: 13.5,
      },
    }),
  );
  await page.addInitScript(
    (to) => localStorage.setItem("blip.map-theme", JSON.stringify(to)),
    look,
  );
  // A device that says where it is when it is told to.
  await page.addInitScript(() => {
    const watching = new Set();
    window.stand = (coords) =>
      watching.forEach((tell) => tell({ coords, timestamp: Date.now() }));
    Object.defineProperty(navigator, "geolocation", {
      value: {
        watchPosition: (tell) => watching.add(tell).size,
        clearWatch: () => watching.clear(),
        getCurrentPosition: () => {},
      },
    });
  });
  await page.clock.setFixedTime(new Date("2026-12-28T06:20:00+05:30"));
  await page.goto(base);
  await page.getByLabel("Username").fill("player");
  await page.getByLabel("Password").fill("mock");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Username").waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => sessionStorage.getItem("blip.mock.state") && window.blipMap?.loaded(),
  );
  await page.locator(".mk-wrap").first().waitFor();
  await page.locator(".obj-tag").click();
  await page.getByRole("button", { name: /^Start/ }).click();
  await page.getByText(/ started/).waitFor();
  await page.evaluate(
    ([place, [latitude, longitude]]) => {
      const mock = JSON.parse(sessionStorage.getItem("blip.mock.state"));
      for (const one of mock.places)
        if (one.id === place) Object.assign(one, { latitude, longitude });
      Object.assign(mock.areas[0], {
        cell: "10/518/352",
        state: "ready",
        file: "areas/10-518-352-20261224.pmtiles",
      });
      mock.areas.length = 1;
      sessionStorage.setItem("blip.mock.state", JSON.stringify(mock));
      localStorage.removeItem("blip.queries");
    },
    [JETTY, goal],
  );
  // At the open mission, the app does not fly to the first position.
  await page.goto(`${base}${path ?? `missions/${FERRY}`}`);
  await page.waitForFunction(
    () => window.blipMap?.isSourceLoaded("base") && window.blipMap.loaded(),
  );
  await page.waitForTimeout(1500);
  return page;
}
const stand = (page, [latitude, longitude]) =>
  page.evaluate((coords) => window.stand(coords), {
    latitude,
    longitude,
    accuracy: 12,
  });
const HAS_WAY = () => {
  const data = window.blipMap.getSource("blip-waypoint")?.serialize().data;
  return data?.coordinates[0]?.length > 2;
};

/**
 * Notes from now on the time between frames, and how long the page was busy at a
 * stretch: a message to itself has to wait for so long. Chrome also says itself when
 * that was more than 50 ms.
 */
const watchFrames = (page) =>
  page.evaluate(() => {
    let last = performance.now();
    const seen = { gaps: [], long: null };
    if (PerformanceObserver.supportedEntryTypes.includes("longtask")) {
      seen.long = 0;
      new PerformanceObserver((list) => {
        seen.long += list.getEntries().length;
      }).observe({ type: "longtask" });
    }
    const tick = () => {
      const now = performance.now();
      seen.gaps.push(now - last);
      last = now;
      if (!seen.stopped) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    seen.busy = 0;
    const { port1, port2 } = new MessageChannel();
    let sent = last;
    port1.onmessage = () => {
      const now = performance.now();
      seen.busy = Math.max(seen.busy, now - sent);
      sent = now;
      if (!seen.stopped) port2.postMessage(null);
    };
    port2.postMessage(null);
    window.seen = seen;
  });
const frames = (page) =>
  page.evaluate(() => {
    window.seen.stopped = true;
    const { gaps, long, busy } = window.seen;
    return { worst: Math.max(...gaps), long, busy };
  });

try {
  for (let tries = 0; ; tries++) {
    const up = await fetch(base).then(
      (r) => r.ok,
      () => false,
    );
    if (up) break;
    if (tries > 60) throw new Error("The app did not start");
    await new Promise((done) => setTimeout(done, 500));
  }

  for (const [name, kind] of Object.entries({ webkit, chromium })) {
    const browser = await kind.launch(
      name === "chromium" ? { channel: "chromium" } : {},
    );
    const all = { before: [], looking: [], drawing: [], long: 0 };
    for (const [an, a, bn, b, engine] of PAIRS) {
      const page = await open(browser, b);
      const seen = {};
      await watchFrames(page);
      await page.waitForTimeout(1000);
      seen.before = await frames(page);

      await watchFrames(page);
      const asked = Date.now();
      await stand(page, a);
      await page.waitForFunction(HAS_WAY, null, { polling: 10, timeout: 5000 });
      const took = Date.now() - asked;
      seen.looking = await frames(page);
      await watchFrames(page);
      await page.waitForTimeout(900);
      seen.drawing = await frames(page);

      for (const [part, { worst, busy, long }] of Object.entries(seen)) {
        all[part].push([worst, busy]);
        if (part !== "before") all.long += long;
      }
      const label = await page.locator(".wp").textContent();
      const metres = parseFloat(label) * (label.includes("km") ? 1000 : 1);
      const compared = engine
        ? ` (the engine: ${(engine / 1000).toFixed(1)} km by car, ${(((metres - engine) / engine) * 100).toFixed(0)}%)`
        : "";
      const times = Object.entries(seen).map(
        ([part, { worst, busy }]) =>
          `${part} ${worst.toFixed(0)}/${busy.toFixed(0)}`,
      );
      console.log(
        `${name}: ${an} to ${bn}: ${label}${compared}, there after ${took} ms. Longest frame/busy: ${times.join(", ")}`,
      );
      await page.context().close();
    }
    const longest = (part) =>
      `${part} ${[0, 1].map((i) => Math.max(...all[part].map((one) => one[i])).toFixed(0)).join("/")}`;
    console.log(
      `${name}: longest frame/busy of all, in ms: ${["before", "looking", "drawing"].map(longest).join(", ")}`,
    );
    if (name === "chromium")
      console.log(
        `${name}: times that the page was busy for more than 50 ms while looking and drawing: ${all.long}`,
      );
    await browser.close();
  }

  if (out) {
    mkdirSync(out, { recursive: true });
    const browser = await webkit.launch();
    const louvre = [48.8606, 2.3376];
    const views = {
      flat: { center: [2.356, 48.8525], zoom: 13.6, pitch: 0 },
      tilted: { center: [2.349, 48.857], zoom: 14.4, pitch: 60, bearing: 60 },
      start: { center: [2.341, 48.8597], zoom: 16.4, pitch: 60, bearing: 100 },
      goal: { center: [2.3725, 48.8452], zoom: 16.6, pitch: 45, bearing: 20 },
    };
    for (const size of ["phone", "desktop"])
      for (const look of ["day", "sunset", "night"]) {
        const page = await open(browser, [48.8443, 2.3744], {
          size,
          look,
          path: "",
        });
        await stand(page, louvre);
        await page.waitForFunction(HAS_WAY);
        await page.waitForTimeout(2500);
        for (const [name, view] of Object.entries(views)) {
          await page.evaluate(
            (to) =>
              new Promise((done) => {
                window.blipMap.once("idle", () => done());
                window.blipMap.jumpTo({ bearing: 0, ...to });
                window.blipMap.triggerRepaint();
              }),
            view,
          );
          await page.waitForTimeout(250);
          await page.screenshot({
            path: join(out, `${size}-${look}-${name}.png`),
          });
        }
        await page.context().close();
      }
    await browser.close();
    console.log("pictures: 2 sizes, 3 looks, 4 views");
  }
  console.log(`console messages: ${[...new Set(said)].join("; ") || "none"}`);
} finally {
  release();
  // A build would take them along.
  for (const name of Object.keys(FILES)) rmSync(join(tiles, name));
  process.kill(-server.pid);
}
