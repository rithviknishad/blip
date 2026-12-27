// Pictures of unlocking with real map files, in the engine of Safari:
//
//     node docs/evidence/phase-3/3j/look.mjs <folder with map files> <folder for pictures> [name]
//
// The folder holds world.pmtiles up to zoom 5, and the areas of the experiment
// (spikes/s6-world-map/run.sh cuts them): paris, alps, alpsB. The files are linked into
// frontend/public/tiles/, which git ignores. Needs `npm ci` in frontend/.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

const frontend = resolve(import.meta.dirname, "../../../../frontend");
const { webkit } = createRequire(join(frontend, "package.json"))(
  "@playwright/test",
);
const [data, out] = process.argv.slice(2, 4).map((path) => resolve(path));
const only = process.argv[4];
const { default: oneAtATime } = await import(
  join(frontend, "tests/helpers/oneAtATime.ts")
);
const release = await oneAtATime();
const PORT = 24917;
const base = `http://localhost:${PORT}/`;

const FILES = {
  "world.pmtiles": "world",
  "areas/10-518-352-20261224.pmtiles": "paris",
  "areas/10-542-361-20261224.pmtiles": "alps",
  "areas/10-543-361-20261224.pmtiles": "alpsB",
};
const tiles = join(frontend, "public/tiles");
mkdirSync(join(tiles, "areas"), { recursive: true });
mkdirSync(out, { recursive: true });
for (const [name, file] of Object.entries(FILES)) {
  const from = join(data, `${file}.pmtiles`);
  if (!existsSync(from)) throw new Error(`No file ${from}`);
  rmSync(join(tiles, name), { force: true });
  symlinkSync(from, join(tiles, name));
}
const PARIS = "10/518/352";
const AT_PARIS = { center: [2.35, 48.862], zoom: 12.6, pitch: 60 };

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
const SIZES = {
  phone: { width: 390, height: 844 },
  small: { width: 320, height: 640 },
  desktop: { width: 1440, height: 900 },
};
const said = [];

/** The app, signed in, with these areas on the mock server, over Paris. */
async function open(browser, { size, look, areas = [], view = AT_PARIS }) {
  const phone = size !== "desktop";
  const context = await browser.newContext({
    viewport: SIZES[size],
    deviceScaleFactor: phone ? 2 : 1,
    hasTouch: phone,
  });
  const page = await context.newPage();
  page.on(
    "console",
    (m) => /error|warning/.test(m.type()) && said.push(`${size}: ${m.text()}`),
  );
  page.on("pageerror", (e) => said.push(e.message));
  await page.route("**/config.json", (route) =>
    route.fulfill({
      json: {
        api_url: "",
        map_center: { latitude: view.center[1], longitude: view.center[0] },
        map_zoom: view.zoom,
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
  await page.evaluate((wanted) => {
    const mock = JSON.parse(sessionStorage.getItem("blip.mock.state"));
    const [first] = mock.areas;
    mock.areas = wanted.map((area, i) => ({
      ...first,
      id: `40000000-0000-4000-8000-00000000001${i}`,
      is_home: false,
      file: `areas/${area.cell.replaceAll("/", "-")}-20261224.pmtiles`,
      ...area,
    }));
    sessionStorage.setItem("blip.mock.state", JSON.stringify(mock));
    localStorage.removeItem("blip.queries");
  }, areas);
  await page.reload();
  await page.waitForFunction(() => window.blipMap?.getLayer("blip-locked"));
  await page.evaluate((to) => window.blipMap.jumpTo(to), view);
  return page;
}

const shoot = (page, name) =>
  page.screenshot({ path: join(out, `${name}.jpg`), quality: 82 });
const settle = (page, ms = 1500) => page.waitForTimeout(ms);

const LIST = [
  { cell: PARIS, name: "Paris", bytes: 60_190_697, is_home: true },
  { cell: "10/542/361", name: "Schlanders - Silandro", bytes: 6_075_293 },
  { cell: "10/543/361", name: "Merano - Meran", bytes: 8_884_736 },
  {
    cell: "10/538/366",
    name: "Milan",
    state: "failed",
    error: "too_big",
    bytes: 0,
    file: null,
  },
  {
    cell: "10/536/358",
    name: "Zurich",
    state: "cutting",
    bytes: 0,
    file: null,
  },
];

const scenes = {
  /** The offer, the wait, the moment it opens, about every eighth of a second. */
  async unlock(browser, size, look) {
    const page = await open(browser, { size, look });
    const pill = page.getByRole("button", { name: "Unlock Paris" });
    await pill.waitFor();
    await settle(page);
    const name = `unlock-${size}-${look}`;
    await shoot(page, `${name}-0-offer`);
    await pill.click();
    await settle(page, 1200);
    await shoot(page, `${name}-1-waiting`);
    await page.waitForFunction(
      () => window.blipMap.getLayer("blip-lights"),
      null,
      { polling: 16 },
    );
    for (let i = 0; i < 14; i++) await shoot(page, `${name}-2-${10 + i}`);
    await settle(page, 2500);
    await shoot(page, `${name}-3-open`);
    await page.context().close();
  },
  async failed(browser, size, look) {
    const page = await open(browser, {
      size,
      look,
      areas: [
        { cell: PARIS, name: "Paris", state: "failed", file: null, bytes: 0 },
      ].map((area) => ({ ...area, error: "source_unavailable" })),
    });
    await page.getByText("Paris didn't unlock").waitFor();
    await settle(page);
    await shoot(page, `failed-${size}-${look}`);
    await page.context().close();
  },
  async keep(browser, size, look) {
    const page = await open(browser, { size, look, areas: LIST.slice(0, 1) });
    await page.getByText("Keep for offline?").waitFor();
    await settle(page);
    await shoot(page, `keep-${size}-${look}`);
    await page.context().close();
  },
  async lost(browser, size, look) {
    const page = await open(browser, { size, look, areas: LIST.slice(1, 3) });
    await page.waitForFunction(
      () =>
        (localStorage.getItem("blip.kept-areas") ?? "").split("kept").length >
        2,
    );
    await page.evaluate(() => caches.delete("blip-map-files-v1"));
    await page.reload();
    await page.getByText("2 areas gone").waitFor();
    await page.waitForFunction(() => window.blipMap?.loaded());
    await page.evaluate((to) => window.blipMap.jumpTo(to), {
      center: [10.72, 46.68],
      zoom: 11,
      pitch: 60,
    });
    await settle(page);
    await shoot(page, `lost-${size}-${look}`);
    await page.context().close();
  },
  async list(browser, size, look) {
    const page = await open(browser, { size, look, areas: LIST });
    // Without a reload: a private session of this engine forgets its caches when
    // no page and no service worker holds them, and there is none in development.
    await page.evaluate(() => {
      history.pushState({}, "", "/settings/areas");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.getByText("6.1 MB, on this device").waitFor();
    await settle(page);
    await shoot(page, `list-${size}-${look}`);
    await page.getByRole("button", { name: "Remove Merano - Meran" }).click();
    await page.getByRole("alertdialog").waitFor();
    await settle(page, 600);
    await shoot(page, `list-${size}-${look}-remove`);
    await page.context().close();
  },
};

try {
  const browser = await webkit.launch();
  for (const [scene, run] of Object.entries(scenes)) {
    if (only && !only.startsWith(scene)) continue;
    for (const [size, look] of [
      ["phone", "night"],
      ["phone", "day"],
      ["small", "sunset"],
      ["desktop", "night"],
      ["desktop", "day"],
    ]) {
      if (only?.includes("-") && only !== `${scene}-${size}-${look}`) continue;
      await run(browser, size, look);
      console.log(`${scene}, ${size}, ${look}`);
    }
  }
  await browser.close();
  console.log(`console messages: ${[...new Set(said)].join("\n") || "none"}`);
} finally {
  process.kill(-server.pid);
  release();
}
