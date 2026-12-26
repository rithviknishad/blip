// Looks at the app with real map files, in the engines of Safari and Chrome:
//
//     node docs/evidence/phase-3/3h/look.mjs <folder with map files> [folder for pictures]
//
// The folder holds world.pmtiles up to zoom 5, and the areas of the experiment
// (spikes/s6-world-map/run.sh cuts them): paris, alps, alpsB, alpsAB. The files are
// linked into frontend/public/tiles/, which git ignores. Needs `npm ci` in frontend/.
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
const PORT = 24817;
const base = `http://localhost:${PORT}/`;

const FILES = {
  "world.pmtiles": "world",
  "both.pmtiles": "alpsAB",
  "areas/10-518-352-20261224.pmtiles": "paris",
  "areas/10-542-361-20261224.pmtiles": "alps",
  "areas/10-543-361-20261224.pmtiles": "alpsB",
};
const tiles = join(frontend, "public/tiles");
mkdirSync(join(tiles, "areas"), { recursive: true });
for (const [name, file] of Object.entries(FILES)) {
  const from = join(data, `${file}.pmtiles`);
  if (!existsSync(from)) throw new Error(`No file ${from}`);
  rmSync(join(tiles, name), { force: true });
  symlinkSync(from, join(tiles, name));
}

const PARIS = "10/518/352";
const PAIR = ["10/542/361", "10/543/361"];
const BORDER = [(543 / 1024) * 360 - 180, 46.68];

const server = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], {
  cwd: frontend,
  env: { ...process.env, VITE_MOCK: "1" },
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

const HUD =
  ".top, .bottom, .side, .board, .mk-wrap, .wp, .edge, .me, .haze, footer";
const said = [];

/** The app, signed in, with these areas unlocked or on their way. */
async function open(
  browser,
  { size, areas, look = "day", city, state = "ready" },
) {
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
  await page.route("**/config.json", (route) =>
    route.fulfill({
      json: {
        api_url: "",
        tiles_url: city,
        map_center: { latitude: 48.88, longitude: 2.4 },
        map_zoom: 11.3,
      },
    }),
  );
  await page.addInitScript(
    (to) => localStorage.setItem("blip.map-theme", JSON.stringify(to)),
    look,
  );
  await page.goto(base);
  await page.getByLabel("Username").fill("player");
  await page.getByLabel("Password").fill("mock");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Username").waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => sessionStorage.getItem("blip.mock.state") && window.blipMap?.loaded(),
  );
  await page.evaluate(
    ([cells, how]) => {
      const mock = JSON.parse(sessionStorage.getItem("blip.mock.state"));
      const [first] = mock.areas;
      mock.areas = cells.map((cell, i) => ({
        ...first,
        id: `40000000-0000-4000-8000-00000000001${i}`,
        cell,
        state: how,
        file:
          how === "ready"
            ? `areas/${cell.replaceAll("/", "-")}-20261224.pmtiles`
            : null,
      }));
      sessionStorage.setItem("blip.mock.state", JSON.stringify(mock));
      localStorage.removeItem("blip.queries");
    },
    [areas, state],
  );
  await page.reload();
  await page.waitForFunction(() => window.blipMap?.getLayer("blip-locked"));
  // The city file of an old installation is known only after its header is read.
  // Its ground clears then, and a picture would show some of the mist.
  if (city) await page.waitForTimeout(2500);
  return page;
}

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
const pixelsApart = (page, one, two) =>
  page.evaluate(
    async (pictures) => {
      const [a, b] = await Promise.all(
        pictures.map(async (base64) => {
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
          const image = await createImageBitmap(new Blob([bytes]));
          const context = new OffscreenCanvas(
            image.width,
            image.height,
          ).getContext("2d");
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height).data;
        }),
      );
      let apart = 0;
      for (let i = 0; i < a.length; i += 4)
        if ([0, 1, 2].some((c) => Math.abs(a[i + c] - b[i + c]) > 8)) apart++;
      return `${apart} of ${a.length / 4}`;
    },
    [one.toString("base64"), two.toString("base64")],
  );

try {
  for (const [name, kind] of Object.entries({ webkit, chromium })) {
    const browser = await kind.launch(
      name === "chromium" ? { channel: "chromium" } : {},
    );

    let page = await open(browser, { areas: [PARIS] });
    const bare = [];
    let views = 0;
    for (const center of [
      [2.35, 48.857],
      [2.46, 48.92],
      [4.84, 45.76],
      [-1.6, 48.75],
      [-150, 0.5],
      [25, 80],
    ])
      for (const zoom of [1, 3, 6, 9, 12, 15, 17, 20]) {
        await goTo(page, { center, zoom });
        views++;
        const spots = await page.evaluate(() => {
          let [empty, all] = [0, 0];
          for (let x = 20; x < innerWidth; x += 50)
            for (let y = 20; y < innerHeight; y += 50) {
              all++;
              const layers = [
                "earth",
                "water",
                "blip-world-earth",
                "blip-world-water",
              ];
              const found = window.blipMap.queryRenderedFeatures(
                [
                  [x - 2, y - 2],
                  [x + 2, y + 2],
                ],
                { layers },
              );
              if (!found.length) empty++;
            }
          return [empty, all];
        });
        if (spots[0])
          bare.push(`${center} zoom ${zoom}: ${spots.join(" of ")} spots`);
      }
    console.log(
      `${name}: ${views} views, without land or water: ${bare.join("; ") || "none"}`,
    );

    const twice = [];
    let names = 0;
    for (const zoom of [5, 6.5, 8, 9.5, 11]) {
      await goTo(page, { center: [2.35, 48.857], zoom });
      const drawn = await page.evaluate(() =>
        window.blipMap
          .queryRenderedFeatures({
            layers: ["city-label", "district-label", "blip-world-city-label"],
          })
          .map((f) => [
            f.properties["name:en"] ?? f.properties.name,
            ...f.geometry.coordinates,
          ]),
      );
      names += drawn.length;
      drawn.forEach(([label, x, y], i) => {
        if (
          drawn
            .slice(0, i)
            .some(
              (o) =>
                o[0] === label &&
                Math.hypot(o[1] - x, o[2] - y) > 0.0005 &&
                Math.hypot(o[1] - x, o[2] - y) < 0.2,
            )
        )
          twice.push(`${label} at ${zoom}`);
      });
    }
    console.log(
      `${name}: ${names} names at 5 zooms around Paris, twice: ${twice.join(", ") || "none"}`,
    );
    await page.context().close();

    const pictures = [];
    for (const how of [
      { areas: PAIR },
      { areas: [], city: "/tiles/both.pmtiles" },
    ]) {
      page = await open(browser, how);
      const list = [];
      for (const zoom of [7.5, 9, 11.5, 14]) {
        await goTo(page, { center: BORDER, zoom });
        // Far from the outer edges, which are not the same: one file is a hair smaller.
        const half = zoom < 9 ? 12 : 60;
        list.push(
          await page.screenshot({
            clip: {
              x: 195 - half,
              y: 422 - half,
              width: 2 * half,
              height: 2 * half,
            },
            style: `${HUD} { visibility: hidden !important }`,
          }),
        );
      }
      pictures.push(list);
    }
    const apart = [];
    for (let i = 0; i < 4; i++)
      apart.push(await pixelsApart(page, pictures[0][i], pictures[1][i]));
    console.log(
      `${name}: two areas against one file with both, pixels that differ at zoom 7.5, 9, 11.5, 14: ${apart.join(", ")}`,
    );

    page = await open(browser, {
      areas: [PARIS],
      state: "waiting",
      look: "night",
    });
    const frames = await page.evaluate(async () => {
      const times = [];
      let last = performance.now();
      const tick = (at) => {
        times.push(at - last);
        last = at;
        if (times.length < 480) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      while (times.length < 480)
        await new Promise((done) => setTimeout(done, 100));
      const sorted = times.slice(1).sort((a, b) => a - b);
      const streets = window.blipMap.queryRenderedFeatures({
        layers: ["minor-road", "medium-road"],
      }).length;
      return `median ${sorted[240].toFixed(1)} ms, 95% under ${sorted[456].toFixed(1)} ms, worst ${sorted.at(-1).toFixed(1)} ms, ${streets} streets afterwards`;
    });
    console.log(
      `${name}: 8 seconds of waiting, cutting and clearing, for each frame: ${frames}`,
    );
    await browser.close();
  }

  if (out) {
    mkdirSync(out, { recursive: true });
    const browser = await webkit.launch();
    const views = {
      world: { center: [12, 34], zoom: 1.7 },
      country: { center: [2.35, 47.4], zoom: 5 },
      region: { center: [2.35, 48.857], zoom: 8 },
      flat: { center: [2.43, 48.89], zoom: 12.2 },
      tilted: { center: [2.44, 48.9], zoom: 13.2, pitch: 60 },
      streets: { center: [2.452, 48.857], zoom: 15.6, pitch: 60, bearing: 35 },
      horizon: { center: [2.43, 48.89], zoom: 12.6, pitch: 75, bearing: -20 },
      locked: { center: [4.84, 45.76], zoom: 11, pitch: 45 },
    };
    for (const size of ["phone", "desktop"])
      for (const look of ["day", "sunset", "night"]) {
        const page = await open(browser, { size, look, areas: [PARIS] });
        for (const [name, view] of Object.entries(views)) {
          await goTo(page, view);
          await page.screenshot({
            path: join(out, `${size}-${look}-${name}.png`),
            style: "[data-sonner-toaster] { visibility: hidden !important }",
          });
        }
        await page.context().close();
      }
    const page = await open(browser, {
      look: "night",
      areas: [PARIS],
      state: "waiting",
    });
    for (let i = 10; i < 60; i++) {
      await page.screenshot({ path: join(out, `unlock-${i}.png`) });
      await page.waitForTimeout(60);
    }
    await browser.close();
    console.log(
      `pictures: 2 sizes, 3 looks, ${Object.keys(views).length} views`,
    );
  }
  console.log(`console messages: ${[...new Set(said)].join("; ") || "none"}`);
} finally {
  release();
  process.kill(-server.pid);
}
